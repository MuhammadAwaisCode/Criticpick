BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

CREATE SCHEMA cp_product_engine;

REVOKE ALL ON SCHEMA cp_product_engine
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_product_media_writer;

CREATE TABLE cp_product_engine.details (
    product_id uuid PRIMARY KEY
        REFERENCES public.products(id) ON DELETE CASCADE,

    revision bigint NOT NULL DEFAULT 1
        CHECK (revision > 0),

    compare_price numeric(10,2)
        CHECK (
            compare_price > 0
            AND compare_price <= 99999999.99
        ),

    tags text[] NOT NULL DEFAULT '{}'
        CHECK (cardinality(tags) <= 30),

    meta_keywords text NOT NULL DEFAULT ''
        CHECK (char_length(meta_keywords) <= 2000),

    cross_border_requested boolean NOT NULL DEFAULT false,

    weight numeric(14,4)
        CHECK (weight > 0 AND weight <= 100000),

    weight_unit text
        CHECK (weight_unit IN ('kg','g','lb','oz')),

    length_cm numeric(12,3)
        CHECK (length_cm > 0 AND length_cm <= 100000),

    width_cm numeric(12,3)
        CHECK (width_cm > 0 AND width_cm <= 100000),

    height_cm numeric(12,3)
        CHECK (height_cm > 0 AND height_cm <= 100000),

    updated_at timestamptz NOT NULL DEFAULT now(),

    CHECK (
        (weight IS NULL AND weight_unit IS NULL)
        OR
        (weight IS NOT NULL AND weight_unit IS NOT NULL)
    )
);

ALTER TABLE cp_product_engine.details
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE cp_product_engine.details
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_product_media_writer;


-- Securely save additional product attributes.

CREATE FUNCTION public.cp_save_product_details(
    p_product_id uuid,
    p_expected_revision bigint,
    p_compare_price numeric,
    p_tags text[],
    p_meta_keywords text,
    p_cross_border_requested boolean,
    p_weight numeric,
    p_weight_unit text,
    p_length_cm numeric,
    p_width_cm numeric,
    p_height_cm numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_price numeric;
    v_revision bigint;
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

    SELECT price INTO v_price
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

    IF p_compare_price IS NOT NULL AND (
        p_compare_price = 'NaN'::numeric
        OR p_compare_price NOT BETWEEN
            0.01 AND 99999999.99
        OR p_compare_price <> round(p_compare_price,2)
        OR v_price IS NULL
        OR p_compare_price < v_price
    ) THEN
        RAISE EXCEPTION 'Invalid compare price';
    END IF;

    IF p_tags IS NULL
       OR cardinality(p_tags) > 30
       OR (
           cardinality(p_tags) > 0
           AND array_ndims(p_tags) IS DISTINCT FROM 1
       )
       OR EXISTS (
           SELECT 1 FROM unnest(p_tags) AS t(tag)
           WHERE tag IS NULL
              OR char_length(btrim(tag)) NOT BETWEEN 1 AND 60
              OR tag <> btrim(tag)
       )
       OR (
           SELECT count(DISTINCT lower(tag))
           FROM unnest(p_tags) AS t(tag)
       ) <> cardinality(p_tags)
    THEN
        RAISE EXCEPTION 'Invalid or duplicate product tags';
    END IF;

    IF p_meta_keywords IS NULL
       OR char_length(p_meta_keywords) > 2000
       OR p_cross_border_requested IS NULL
    THEN
        RAISE EXCEPTION 'Invalid product metadata';
    END IF;

    IF (p_weight IS NULL)
        IS DISTINCT FROM (p_weight_unit IS NULL)
    THEN
        RAISE EXCEPTION 'Weight and unit must be supplied together';
    END IF;

    IF p_weight IS NOT NULL AND (
        p_weight NOT BETWEEN 0.0001 AND 100000
        OR p_weight <> round(p_weight,4)
        OR p_weight_unit NOT IN ('kg','g','lb','oz')
    ) THEN
        RAISE EXCEPTION 'Invalid weight';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM unnest(ARRAY[
            p_length_cm,
            p_width_cm,
            p_height_cm
        ]) AS t(dimension)
        WHERE dimension IS NOT NULL
          AND (
              dimension NOT BETWEEN 0.001 AND 100000
              OR dimension <> round(dimension,3)
          )
    ) THEN
        RAISE EXCEPTION 'Invalid shipping dimensions';
    END IF;

    SELECT revision INTO v_revision
    FROM cp_product_engine.details
    WHERE product_id = p_product_id;

    v_revision := COALESCE(v_revision,0);

    IF p_expected_revision IS DISTINCT FROM v_revision THEN
        RAISE EXCEPTION 'Product changed. Reload before saving'
            USING ERRCODE = '40001';
    END IF;

    INSERT INTO cp_product_engine.details (
        product_id,
        revision,
        compare_price,
        tags,
        meta_keywords,
        cross_border_requested,
        weight,
        weight_unit,
        length_cm,
        width_cm,
        height_cm,
        updated_at
    )
    VALUES (
        p_product_id,
        v_revision + 1,
        p_compare_price,
        p_tags,
        p_meta_keywords,
        p_cross_border_requested,
        p_weight,
        p_weight_unit,
        p_length_cm,
        p_width_cm,
        p_height_cm,
        clock_timestamp()
    )
    ON CONFLICT (product_id) DO UPDATE SET
        revision = excluded.revision,
        compare_price = excluded.compare_price,
        tags = excluded.tags,
        meta_keywords = excluded.meta_keywords,
        cross_border_requested =
            excluded.cross_border_requested,
        weight = excluded.weight,
        weight_unit = excluded.weight_unit,
        length_cm = excluded.length_cm,
        width_cm = excluded.width_cm,
        height_cm = excluded.height_cm,
        updated_at = excluded.updated_at
    RETURNING revision INTO v_revision;

    RETURN jsonb_build_object(
        'product_id', p_product_id,
        'revision', v_revision
    );
END;
$function$;


-- Securely reload persisted attributes.

CREATE FUNCTION public.cp_get_product_details(
    p_product_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_details jsonb;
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

    SELECT to_jsonb(d)
    INTO v_details
    FROM cp_product_engine.details d
    WHERE d.product_id = p_product_id;

    RETURN jsonb_build_object(
        'product_id', p_product_id,
        'exists', v_details IS NOT NULL,
        'revision', COALESCE(
            (v_details->>'revision')::bigint,0
        ),
        'details', v_details
    );
END;
$function$;


REVOKE ALL ON FUNCTION
    public.cp_save_product_details(
        uuid,bigint,numeric,text[],text,
        boolean,numeric,text,numeric,numeric,numeric
    ),
    public.cp_get_product_details(uuid)
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_product_media_writer;

GRANT EXECUTE ON FUNCTION
    public.cp_save_product_details(
        uuid,bigint,numeric,text[],text,
        boolean,numeric,text,numeric,numeric,numeric
    ),
    public.cp_get_product_details(uuid)
TO authenticated;

COMMIT;
