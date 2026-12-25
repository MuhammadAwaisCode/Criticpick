BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;


DO $guard$
BEGIN
    IF (
        SELECT btrim(
            replace(prosrc,chr(13),''),
            chr(32)||chr(9)||chr(10)
        )
        FROM pg_proc
        WHERE oid=to_regprocedure(
            'public.cp_save_draft_variants(uuid,bigint,jsonb)'
        )
    ) IS DISTINCT FROM btrim(
        replace($expected_save$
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

    IF EXISTS (
        SELECT 1
        FROM cp_product_engine.variants
        WHERE product_id = p_product_id
          AND price_override IS NOT NULL
    ) AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_variants) x(item)
        WHERE NOT (item ? 'price')
    ) THEN
        RAISE EXCEPTION 'Reload using the updated variant editor';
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

        IF v_item ? 'price'
           AND jsonb_typeof(v_item->'price')
               IS DISTINCT FROM 'null'
        THEN
            IF jsonb_typeof(v_item->'price')
               IS DISTINCT FROM 'number'
            THEN
                RAISE EXCEPTION 'Invalid variant price';
            END IF;

            IF (v_item->>'price')::numeric
                   NOT BETWEEN 0.01 AND 99999999.99
               OR (v_item->>'price')::numeric
                   <> round((v_item->>'price')::numeric, 2)
            THEN
                RAISE EXCEPTION 'Invalid variant price';
            END IF;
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
        price_override,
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
        (x.item->>'price')::numeric,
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
$expected_save$,chr(13),''),
        chr(32)||chr(9)||chr(10)
    ) THEN
        RAISE EXCEPTION 'Variant save baseline changed';
    END IF;

    IF (
        SELECT btrim(
            replace(prosrc,chr(13),''),
            chr(32)||chr(9)||chr(10)
        )
        FROM pg_proc
        WHERE oid=to_regprocedure(
            'public.cp_get_draft_variants(uuid)'
        )
    ) IS DISTINCT FROM btrim(
        replace($expected_read$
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
                'stock',draft_stock,
                'price',price_override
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
$expected_read$,chr(13),''),
        chr(32)||chr(9)||chr(10)
    ) THEN
        RAISE EXCEPTION 'Variant read baseline changed';
    END IF;
END;
$guard$;


DO $guard$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM cp_product_engine.variants
        WHERE price_override IS NOT NULL
    ) THEN
        RAISE EXCEPTION
            'Saved variant prices exist; rollback blocked';
    END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.cp_save_draft_variants(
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

CREATE OR REPLACE FUNCTION public.cp_get_draft_variants(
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

ALTER TABLE cp_product_engine.variants
DROP COLUMN price_override;

COMMIT;
