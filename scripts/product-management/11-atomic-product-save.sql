BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

CREATE TABLE cp_product_engine.save_requests (
    vendor_id uuid NOT NULL,
    request_id uuid NOT NULL,

    product_id uuid NOT NULL
        REFERENCES public.products(id)
        ON DELETE CASCADE,

    payload jsonb NOT NULL,
    result jsonb NOT NULL,

    created_at timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (vendor_id, request_id)
);

ALTER TABLE cp_product_engine.save_requests
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON cp_product_engine.save_requests
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_product_media_writer;


CREATE FUNCTION public.cp_save_complete_product(
    p_request_id uuid,
    p_product_id uuid,
    p_expected_revision bigint,
    p_category_id uuid,
    p_title text,
    p_description text,
    p_price numeric,
    p_sku text,
    p_slug text,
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
    v_product_id uuid;
    v_payload jsonb;
    v_core jsonb;
    v_details jsonb;
    v_result jsonb;
    v_request cp_product_engine.save_requests%ROWTYPE;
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

    IF p_request_id IS NULL
       OR p_expected_revision IS NULL
       OR p_expected_revision < 0
       OR (
           p_product_id IS NULL
           AND p_expected_revision <> 0
       )
    THEN
        RAISE EXCEPTION 'Invalid save request';
    END IF;

    v_payload := jsonb_build_array(
        p_product_id,
        p_expected_revision,
        p_category_id,
        p_title,
        p_description,
        p_price,
        p_sku,
        p_slug,
        p_compare_price,
        p_tags,
        p_meta_keywords,
        p_cross_border_requested,
        p_weight,
        p_weight_unit,
        p_length_cm,
        p_width_cm,
        p_height_cm
    );

    IF octet_length(v_payload::text) > 131072 THEN
        RAISE EXCEPTION 'Product payload too large';
    END IF;

    -- Serialize duplicate save requests.

    PERFORM pg_advisory_xact_lock(
        hashtextextended(
            v_actor::text || ':' || p_request_id::text,
            0
        )
    );

    SELECT *
    INTO v_request
    FROM cp_product_engine.save_requests
    WHERE vendor_id = v_actor
      AND request_id = p_request_id;

    IF FOUND THEN

        IF v_request.payload IS DISTINCT FROM v_payload THEN
            RAISE EXCEPTION
                'Request ID already used with different data';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.products
            WHERE id = v_request.product_id
              AND vendor_id = v_actor
              AND currency = 'PKR'
              AND is_approved IS FALSE
        ) THEN
            RAISE EXCEPTION 'Editable product required'
                USING ERRCODE = '42501';
        END IF;

        RETURN v_request.result ||
            jsonb_build_object('replayed',true);
    END IF;

    IF p_product_id IS NOT NULL THEN

        PERFORM 1
        FROM public.products
        WHERE id = p_product_id
          AND vendor_id = v_actor
          AND currency = 'PKR'
          AND is_approved IS FALSE
        FOR NO KEY UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Editable product required'
                USING ERRCODE = '42501';
        END IF;

    END IF;

    -- Existing secured core product operation.

    v_core := public.save_product_draft(
        v_actor,
        p_category_id,
        p_title,
        p_description,
        p_price,
        p_sku,
        p_slug,
        p_product_id
    );

    v_product_id := (v_core->>'product_id')::uuid;

    IF v_product_id IS NULL
       OR v_core->>'vendor_id'
          IS DISTINCT FROM v_actor::text
       OR v_core->>'status'
          IS DISTINCT FROM 'draft'
       OR v_core->>'currency'
          IS DISTINCT FROM 'PKR'
       OR v_core->'is_approved'
          IS DISTINCT FROM 'false'::jsonb
       OR (
           p_product_id IS NOT NULL
           AND v_product_id <> p_product_id
       )
    THEN
        RAISE EXCEPTION 'Core product save not confirmed';
    END IF;

    -- Additional attributes in the same transaction.

    v_details := public.cp_save_product_details(
        v_product_id,
        p_expected_revision,
        p_compare_price,
        p_tags,
        p_meta_keywords,
        p_cross_border_requested,
        p_weight,
        p_weight_unit,
        p_length_cm,
        p_width_cm,
        p_height_cm
    );

    IF v_details->>'product_id'
       IS DISTINCT FROM v_product_id::text
       OR (v_details->>'revision')::bigint
          IS DISTINCT FROM p_expected_revision + 1
    THEN
        RAISE EXCEPTION 'Product details save not confirmed';
    END IF;

    v_result := jsonb_build_object(
        'product_id',v_product_id,
        'vendor_id',v_actor,
        'revision',(v_details->>'revision')::bigint,
        'currency','PKR',
        'status','draft',
        'is_approved',false,
        'replayed',false
    );

    INSERT INTO cp_product_engine.save_requests (
        vendor_id,
        request_id,
        product_id,
        payload,
        result
    )
    VALUES (
        v_actor,
        p_request_id,
        v_product_id,
        v_payload,
        v_result
    );

    RETURN v_result;
END;
$function$;


CREATE FUNCTION public.cp_get_complete_product(
    p_product_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_core jsonb;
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

    SELECT jsonb_build_object(
        'id',id,
        'title',title,
        'description',description,
        'category_id',category_id,
        'price',price,
        'sku',sku,
        'slug',slug,
        'currency',currency,
        'is_approved',is_approved
    )
    INTO v_core
    FROM public.products
    WHERE id = p_product_id
      AND vendor_id = v_actor
      AND currency = 'PKR'
      AND is_approved IS FALSE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Editable product required'
            USING ERRCODE = '42501';
    END IF;

    v_details := public.cp_get_product_details(
        p_product_id
    );

    RETURN jsonb_build_object(
        'product',v_core,
        'revision',v_details->'revision',
        'details',v_details->'details'
    );
END;
$function$;


REVOKE ALL ON FUNCTION
    public.cp_save_complete_product(
        uuid,uuid,bigint,uuid,text,text,numeric,
        text,text,numeric,text[],text,boolean,
        numeric,text,numeric,numeric,numeric
    ),
    public.cp_get_complete_product(uuid)
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_product_media_writer;

GRANT EXECUTE ON FUNCTION
    public.cp_save_complete_product(
        uuid,uuid,bigint,uuid,text,text,numeric,
        text,text,numeric,text[],text,boolean,
        numeric,text,numeric,numeric,numeric
    ),
    public.cp_get_complete_product(uuid)
TO authenticated;

COMMIT;
