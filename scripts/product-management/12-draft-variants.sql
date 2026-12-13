BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

CREATE TABLE cp_product_engine.variant_sets (
    product_id uuid PRIMARY KEY
        REFERENCES public.products(id)
        ON DELETE CASCADE,

    revision bigint NOT NULL DEFAULT 1
        CHECK (revision > 0),

    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cp_product_engine.variants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    product_id uuid NOT NULL
        REFERENCES cp_product_engine.variant_sets(product_id)
        ON DELETE CASCADE,

    vendor_id uuid NOT NULL,

    dimension text NOT NULL DEFAULT ''
        CHECK (char_length(dimension) <= 100),

    palette text NOT NULL DEFAULT ''
        CHECK (char_length(palette) <= 100),

    sku text NOT NULL
        CHECK (char_length(btrim(sku)) BETWEEN 1 AND 100),

    draft_stock integer NOT NULL DEFAULT 0
        CHECK (draft_stock >= 0),

    sort_order integer NOT NULL
        CHECK (sort_order BETWEEN 0 AND 99),

    CHECK (
        dimension <> '' OR palette <> ''
    ),

    FOREIGN KEY (product_id,vendor_id)
        REFERENCES public.products(id,vendor_id)
        ON DELETE CASCADE,

    UNIQUE (product_id,sort_order)
);

CREATE UNIQUE INDEX cp_variants_vendor_sku_unique
ON cp_product_engine.variants (
    vendor_id,lower(sku)
);

CREATE UNIQUE INDEX cp_variants_options_unique
ON cp_product_engine.variants (
    product_id,lower(dimension),lower(palette)
);

ALTER TABLE cp_product_engine.variant_sets
ENABLE ROW LEVEL SECURITY;

ALTER TABLE cp_product_engine.variants
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON
    cp_product_engine.variant_sets,
    cp_product_engine.variants
FROM PUBLIC,anon,authenticated,service_role,
     authenticator,cp_product_media_writer;


-- Secure variant matrix save.

CREATE FUNCTION public.cp_save_draft_variants(
    p_product_id uuid,
    p_expected_revision bigint,
    p_variants jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_revision bigint;
    v_item jsonb;
    v_total bigint := 0;
BEGIN
    IF v_actor IS NULL
       OR auth.jwt()->>'role'
          IS DISTINCT FROM 'authenticated'
       OR public.cp_catalog_vendor_access(v_actor)
          IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Authorized vendor required'
            USING ERRCODE = '42501';
    END IF;

    PERFORM 1
    FROM public.products
    WHERE id = p_product_id
      AND vendor_id = v_actor
      AND currency = 'PKR'
      AND is_approved IS FALSE
    FOR NO KEY UPDATE;

    IF NOT FOUND
       OR public.cp_catalog_vendor_access(v_actor)
          IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Editable product required'
            USING ERRCODE = '42501';
    END IF;

    IF jsonb_typeof(p_variants)
       IS DISTINCT FROM 'array'
    THEN
        RAISE EXCEPTION 'Invalid variant list';
    END IF;

    IF jsonb_array_length(p_variants) > 100
       OR octet_length(p_variants::text) > 131072
    THEN
        RAISE EXCEPTION 'Variant limit exceeded';
    END IF;

    SELECT revision INTO v_revision
    FROM cp_product_engine.variant_sets
    WHERE product_id = p_product_id;

    v_revision := COALESCE(v_revision,0);

    IF p_expected_revision IS DISTINCT FROM v_revision THEN
        RAISE EXCEPTION 'Variant matrix changed. Reload before saving'
            USING ERRCODE = '40001';
    END IF;

    -- Validate every variant before making writes.

    FOR v_item IN
        SELECT value
        FROM jsonb_array_elements(p_variants)
    LOOP
        IF jsonb_typeof(v_item)
               IS DISTINCT FROM 'object'
           OR jsonb_typeof(v_item->'dimension')
               IS DISTINCT FROM 'string'
           OR jsonb_typeof(v_item->'palette')
               IS DISTINCT FROM 'string'
           OR jsonb_typeof(v_item->'sku')
               IS DISTINCT FROM 'string'
           OR jsonb_typeof(v_item->'stock')
               IS DISTINCT FROM 'number'
        THEN
            RAISE EXCEPTION 'Invalid variant fields';
        END IF;

        IF char_length(
               btrim(v_item->>'dimension')
           ) > 100
           OR char_length(
               btrim(v_item->>'palette')
           ) > 100
           OR char_length(
               btrim(v_item->>'sku')
           ) NOT BETWEEN 1 AND 100
           OR (
               btrim(v_item->>'dimension') = ''
               AND btrim(v_item->>'palette') = ''
           )
        THEN
            RAISE EXCEPTION 'Invalid variant options or SKU';
        END IF;

        IF (v_item->>'stock')
           !~ '^[0-9]{1,10}$'
        THEN
            RAISE EXCEPTION 'Invalid variant stock';
        END IF;

        IF (v_item->>'stock')::bigint > 2147483647 THEN
            RAISE EXCEPTION 'Invalid variant stock';
        END IF;

        v_total := v_total + (v_item->>'stock')::bigint;

        IF v_total > 2147483647 THEN
            RAISE EXCEPTION 'Total variant stock exceeds limit';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.products
            WHERE vendor_id = v_actor
              AND lower(btrim(sku)) =
                  lower(btrim(v_item->>'sku'))
        ) THEN
            RAISE EXCEPTION 'Variant SKU conflicts with product SKU';
        END IF;
    END LOOP;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_variants) AS x(item)
        GROUP BY lower(btrim(item->>'sku'))
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Duplicate variant SKU';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_variants) AS x(item)
        GROUP BY
            lower(btrim(item->>'dimension')),
            lower(btrim(item->>'palette'))
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Duplicate variant options';
    END IF;

    INSERT INTO cp_product_engine.variant_sets (
        product_id,revision
    )
    VALUES (
        p_product_id,v_revision+1
    )
    ON CONFLICT (product_id)
    DO UPDATE SET
        revision = excluded.revision,
        updated_at = clock_timestamp();

    -- Replace draft-only rows atomically.
    -- Preserve existing IDs for unchanged SKUs.

    WITH previous AS (
        DELETE FROM cp_product_engine.variants
        WHERE product_id = p_product_id
        RETURNING id,sku
    )
    INSERT INTO cp_product_engine.variants (
        id,
        product_id,
        vendor_id,
        dimension,
        palette,
        sku,
        draft_stock,
        sort_order
    )
    SELECT
        COALESCE(previous.id,gen_random_uuid()),
        p_product_id,
        v_actor,
        btrim(x.item->>'dimension'),
        btrim(x.item->>'palette'),
        btrim(x.item->>'sku'),
        (x.item->>'stock')::integer,
        (x.position-1)::integer
    FROM jsonb_array_elements(p_variants)
        WITH ORDINALITY AS x(item,position)
    LEFT JOIN previous
        ON lower(previous.sku) =
           lower(btrim(x.item->>'sku'));

    RETURN jsonb_build_object(
        'product_id',p_product_id,
        'revision',v_revision+1,
        'variant_count',jsonb_array_length(p_variants),
        'draft_stock_total',v_total
    );
END;
$function$;


-- Reload saved variants.

CREATE FUNCTION public.cp_get_draft_variants(
    p_product_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_revision bigint;
    v_rows jsonb;
BEGIN
    IF v_actor IS NULL
       OR auth.jwt()->>'role'
          IS DISTINCT FROM 'authenticated'
       OR public.cp_catalog_vendor_access(v_actor)
          IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Authorized vendor required'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.products
        WHERE id = p_product_id
          AND vendor_id = v_actor
          AND currency = 'PKR'
          AND is_approved IS FALSE
    ) THEN
        RAISE EXCEPTION 'Editable product required'
            USING ERRCODE = '42501';
    END IF;

    SELECT revision INTO v_revision
    FROM cp_product_engine.variant_sets
    WHERE product_id = p_product_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id',id,
                'dimension',dimension,
                'palette',palette,
                'sku',sku,
                'stock',draft_stock
            )
            ORDER BY sort_order
        ),
        '[]'::jsonb
    )
    INTO v_rows
    FROM cp_product_engine.variants
    WHERE product_id = p_product_id;

    RETURN jsonb_build_object(
        'product_id',p_product_id,
        'revision',COALESCE(v_revision,0),
        'variants',v_rows
    );
END;
$function$;


-- Prevent premature publication of variant products.

CREATE FUNCTION public.cp_block_unready_variant_publication()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
BEGIN
    IF NEW.is_approved IS TRUE
       AND EXISTS (
           SELECT 1
           FROM cp_product_engine.variants
           WHERE product_id = NEW.id
       )
    THEN
        RAISE EXCEPTION
            'Variant commerce integration is not ready';
    END IF;

    RETURN NEW;
END;
$function$;

CREATE TRIGGER cp_variant_publication_guard
BEFORE UPDATE OF is_approved
ON public.products
FOR EACH ROW
WHEN (NEW.is_approved IS TRUE)
EXECUTE FUNCTION
    public.cp_block_unready_variant_publication();


REVOKE ALL ON FUNCTION
    public.cp_save_draft_variants(uuid,bigint,jsonb),
    public.cp_get_draft_variants(uuid),
    public.cp_block_unready_variant_publication()
FROM PUBLIC,anon,authenticated,service_role,
     authenticator,cp_product_media_writer;

GRANT EXECUTE ON FUNCTION
    public.cp_save_draft_variants(uuid,bigint,jsonb),
    public.cp_get_draft_variants(uuid)
TO authenticated;

COMMIT;
