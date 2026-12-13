BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.cp_reorder_draft_images(
    p_product_id uuid,
    p_expected uuid[],
    p_order uuid[]
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_current uuid[];
    v_count integer;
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

    IF EXISTS (
        SELECT 1
        FROM public.product_images
        WHERE product_id = p_product_id
          AND (
            storage_bucket IS DISTINCT FROM
                'product-image-drafts'
            OR public.cp_draft_image_path_allowed(
                storage_path
            ) IS DISTINCT FROM true
            OR public.cp_trusted_product_image(
                storage_path
            ) IS DISTINCT FROM true
            OR sort_order IS NULL
            OR sort_order NOT BETWEEN 0 AND 9
          )
    ) THEN
        RAISE EXCEPTION 'Unsupported image set';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM cp_product_media.reservations r
        WHERE r.product_id = p_product_id
          AND r.expires_at > clock_timestamp()
          AND NOT EXISTS (
              SELECT 1
              FROM public.product_images i
              WHERE i.storage_path = r.path
                AND i.product_id = p_product_id
          )
    ) THEN
        RAISE EXCEPTION 'Finish pending image uploads first';
    END IF;

    SELECT array_agg(id ORDER BY sort_order,id)
    INTO v_current
    FROM public.product_images
    WHERE product_id = p_product_id;

    v_count := COALESCE(cardinality(v_current),0);

    IF v_count NOT BETWEEN 1 AND 10
       OR p_expected IS DISTINCT FROM v_current
       OR p_order IS NULL
       OR array_ndims(p_order) IS DISTINCT FROM 1
       OR array_lower(p_order,1) IS DISTINCT FROM 1
       OR cardinality(p_order) <> v_count
       OR array_position(p_order,NULL::uuid) IS NOT NULL
       OR (
           SELECT array_agg(x ORDER BY x)
           FROM unnest(p_order) AS t(x)
       ) IS DISTINCT FROM (
           SELECT array_agg(x ORDER BY x)
           FROM unnest(v_current) AS t(x)
       )
    THEN
        RAISE EXCEPTION 'Invalid or stale image order';
    END IF;

    IF p_order = v_current THEN
        RETURN true;
    END IF;

    UPDATE public.product_images
    SET sort_order = sort_order + 10
    WHERE product_id = p_product_id;

    UPDATE public.product_images i
    SET sort_order = (x.position - 1)::integer
    FROM unnest(p_order)
         WITH ORDINALITY AS x(image_id,position)
    WHERE i.id = x.image_id
      AND i.product_id = p_product_id;

    IF (
        SELECT array_agg(id ORDER BY sort_order,id)
        FROM public.product_images
        WHERE product_id = p_product_id
    ) IS DISTINCT FROM p_order THEN
        RAISE EXCEPTION 'Image ordering not confirmed';
    END IF;

    RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION
    public.cp_reorder_draft_images(uuid,uuid[],uuid[])
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_product_media_writer;

GRANT EXECUTE ON FUNCTION
    public.cp_reorder_draft_images(uuid,uuid[],uuid[])
TO authenticated;

COMMIT;
