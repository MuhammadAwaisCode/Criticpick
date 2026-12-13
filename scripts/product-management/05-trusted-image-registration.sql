-- PM-10B.2: require trusted image validation before registration.
-- Reviewed live baseline only. Do not run until approved.
BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Expected postgres migration role';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'criticpick_image_executor'
          AND NOT rolcanlogin AND NOT rolbypassrls AND NOT rolsuper
    ) OR pg_has_role('authenticated', 'criticpick_image_executor', 'MEMBER')
      OR pg_has_role('anon', 'criticpick_image_executor', 'MEMBER')
      OR pg_has_role('authenticator', 'criticpick_image_executor', 'MEMBER') THEN
        RAISE EXCEPTION 'Image executor role is not isolated';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p
        WHERE p.oid = to_regprocedure('public.register_product_image(uuid,text,text,integer)')
          AND pg_get_userbyid(p.proowner) = 'criticpick_image_executor'
          AND p.prosecdef AND p.provolatile = 'v'
          AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
          AND p.proacl @> ARRAY['criticpick_image_executor=X/criticpick_image_executor','authenticated=X/criticpick_image_executor']::aclitem[]
          AND cardinality(p.proacl) = 2
          AND encode(sha256(convert_to(btrim(replace(pg_get_functiondef(p.oid), chr(13) || chr(10), chr(10)), chr(10)), 'UTF8')), 'hex') = '83204234ac9531eced0098291e7dd80d2014fa2e2caffe6e132c6700fd8ab5c7'
    ) THEN
        RAISE EXCEPTION 'Registration function differs from reviewed definition';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p
        WHERE p.oid = to_regprocedure('public.cp_trusted_product_image(text)')
          AND pg_get_userbyid(p.proowner) = 'postgres'
          AND p.prosecdef AND p.provolatile = 's'
          AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
          AND btrim(p.prosrc, E'\n\r\t ') = btrim($body$ SELECT EXISTS(SELECT 1 FROM public.product_image_validation_receipts r WHERE r.storage_path=p_path AND r.object_identity=public.cp_product_image_object_identity(p_path));$body$, E'\n\r\t ')
          AND p.proacl @> ARRAY['postgres=X/postgres']::aclitem[]
          AND cardinality(p.proacl) = 1
          AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
          AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
          AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
          AND NOT has_function_privilege('criticpick_image_executor', p.oid, 'EXECUTE')
    ) THEN
        RAISE EXCEPTION 'Trusted image helper differs from reviewed security contract';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p
        WHERE p.oid = to_regprocedure('public.cp_product_image_object_identity(text)')
          AND pg_get_userbyid(p.proowner) = 'postgres'
          AND p.prosecdef AND p.provolatile = 's'
          AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
          AND encode(sha256(convert_to(btrim(replace(pg_get_functiondef(p.oid), chr(13) || chr(10), chr(10)), chr(10)), 'UTF8')), 'hex') = 'b5839412904595d141e8d9e74540b9e3d795e8c59efb3f1e45f05bb7780f24b0'
    ) THEN
        RAISE EXCEPTION 'Reviewed cp_product_image_object_identity definition changed';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p
        WHERE p.oid = to_regprocedure('public.cp_draft_image_object_exists(text)')
          AND pg_get_userbyid(p.proowner) = 'postgres'
          AND p.prosecdef AND p.provolatile = 's'
          AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
          AND encode(sha256(convert_to(btrim(replace(pg_get_functiondef(p.oid), chr(13) || chr(10), chr(10)), chr(10)), 'UTF8')), 'hex') = '00bca6eb250db38bd2a011f15b827f1e7447a2cfd5e8de56354a90cfc0b7befa'
    ) THEN
        RAISE EXCEPTION 'Reviewed cp_draft_image_object_exists definition changed';
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.product_images pi
        WHERE pi.storage_bucket = 'product-image-drafts'
          AND public.cp_trusted_product_image(pi.storage_path) IS DISTINCT FROM true
    ) THEN
        RAISE EXCEPTION 'Untrusted registered images exist; review before migration';
    END IF;
END;
$guard$;

GRANT EXECUTE ON FUNCTION public.cp_trusted_product_image(text) TO criticpick_image_executor;

CREATE OR REPLACE FUNCTION public.register_product_image(p_product_id uuid, p_storage_path text, p_alt_text text DEFAULT NULL::text, p_sort_order integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
    v_vendor_id uuid;
    v_image_id uuid;
    v_is_main boolean;
    v_existing public.product_images%ROWTYPE;
BEGIN
    IF public.cp_draft_image_path_allowed(p_storage_path)
       IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION
            'Authorized draft image access required'
            USING ERRCODE = '42501';
    END IF;

    IF p_product_id IS NULL
       OR split_part(p_storage_path,'/',2)
          IS DISTINCT FROM p_product_id::text
    THEN
        RAISE EXCEPTION 'Image product path mismatch';
    END IF;

    IF char_length(p_alt_text) > 500 THEN
        RAISE EXCEPTION 'Image alt text too long';
    END IF;

    IF p_sort_order IS NULL
       OR p_sort_order NOT BETWEEN 0 AND 9
    THEN
        RAISE EXCEPTION 'Invalid image sort order';
    END IF;

    -- Serialize image registration for this product.

    SELECT p.vendor_id
    INTO v_vendor_id
    FROM public.products p
    WHERE p.id = p_product_id
      AND p.is_approved IS FALSE
      AND p.currency = 'PKR'
      AND p.vendor_id::text =
          split_part(p_storage_path,'/',1)
    FOR NO KEY UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Authorized product draft required'
            USING ERRCODE = '42501';
    END IF;

    -- Verify ownership again and confirm that Storage
    -- contains a current object with valid size metadata.

    IF public.cp_draft_image_object_exists(p_storage_path)
       IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION
            'Authorized uploaded image not found';
    END IF;

    -- A current trusted receipt is required for new registrations and retries.
    IF public.cp_trusted_product_image(p_storage_path)
       IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Trusted image validation required'
            USING ERRCODE = '42501';
    END IF;

    -- Identical registration retry returns existing ID.

    SELECT *
    INTO v_existing
    FROM public.product_images
    WHERE storage_bucket = 'product-image-drafts'
      AND storage_path = p_storage_path;

    IF FOUND THEN

        IF v_existing.product_id
           IS DISTINCT FROM p_product_id
           OR v_existing.alt_text
              IS DISTINCT FROM p_alt_text
           OR v_existing.sort_order
              IS DISTINCT FROM p_sort_order
        THEN
            RAISE EXCEPTION
                'Image already registered with different metadata';
        END IF;

        RETURN jsonb_build_object(
            'image_id',v_existing.id,
            'product_id',v_existing.product_id,
            'storage_bucket',v_existing.storage_bucket,
            'storage_path',v_existing.storage_path,
            'is_main',v_existing.is_main,
            'created',false
        );
    END IF;

    IF (
        SELECT COUNT(*)
        FROM public.product_images
        WHERE product_id = p_product_id
    ) >= 10 THEN
        RAISE EXCEPTION
            'Maximum 10 registered images per product';
    END IF;

    -- First registered image becomes the primary image.

    v_is_main := NOT EXISTS (
        SELECT 1
        FROM public.product_images
        WHERE product_id = p_product_id
          AND is_main IS TRUE
    );

    INSERT INTO public.product_images (
        product_id,
        image_url,
        storage_bucket,
        storage_path,
        alt_text,
        sort_order,
        is_main
    )
    VALUES (
        p_product_id,
        'storage://product-image-drafts/' ||
            p_storage_path,
        'product-image-drafts',
        p_storage_path,
        p_alt_text,
        p_sort_order,
        v_is_main
    )
    RETURNING id INTO v_image_id;

    RETURN jsonb_build_object(
        'image_id',v_image_id,
        'product_id',p_product_id,
        'storage_bucket','product-image-drafts',
        'storage_path',p_storage_path,
        'is_main',v_is_main,
        'created',true
    );
END;
$function$;

DO $verify$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p
        WHERE p.oid = to_regprocedure('public.register_product_image(uuid,text,text,integer)')
          AND pg_get_userbyid(p.proowner) = 'criticpick_image_executor'
          AND p.prosecdef AND p.provolatile = 'v'
          AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
          AND p.proacl @> ARRAY['criticpick_image_executor=X/criticpick_image_executor','authenticated=X/criticpick_image_executor']::aclitem[]
          AND cardinality(p.proacl) = 2
          AND encode(sha256(convert_to(btrim(replace(pg_get_functiondef(p.oid), chr(13) || chr(10), chr(10)), chr(10)), 'UTF8')), 'hex') = '85a5ec78d9b02d742641af081a9e8841c00a6d1def510fdd8b02265aaf01b52c'
    ) THEN
        RAISE EXCEPTION 'Registration function differs from reviewed definition';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p
        WHERE p.oid = to_regprocedure('public.cp_trusted_product_image(text)')
          AND pg_get_userbyid(p.proowner) = 'postgres'
          AND p.prosecdef AND p.provolatile = 's'
          AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
          AND btrim(p.prosrc, E'\n\r\t ') = btrim($body$ SELECT EXISTS(SELECT 1 FROM public.product_image_validation_receipts r WHERE r.storage_path=p_path AND r.object_identity=public.cp_product_image_object_identity(p_path));$body$, E'\n\r\t ')
          AND p.proacl @> ARRAY['postgres=X/postgres','criticpick_image_executor=X/postgres']::aclitem[]
          AND cardinality(p.proacl) = 2
          AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
          AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
          AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
          AND has_function_privilege('criticpick_image_executor', p.oid, 'EXECUTE')
    ) THEN
        RAISE EXCEPTION 'Trusted image helper differs from reviewed security contract';
    END IF;
END;
$verify$;

COMMIT;
