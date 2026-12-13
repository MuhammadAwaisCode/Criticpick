BEGIN;

SET LOCAL search_path = pg_catalog,pg_temp;
SET LOCAL lock_timeout = '5s';


-- Verify the existing restricted writer identity.

CREATE FUNCTION cp_product_media.cleanup_actor()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
    SELECT COALESCE(
        auth.jwt()->>'role' =
            'cp_product_media_writer',
        false
    )
    AND EXISTS (
        SELECT 1
        FROM cp_product_media.writer_binding b
        JOIN auth.users u
          ON u.id = b.writer_id
        WHERE b.singleton
          AND b.writer_id = auth.uid()
          AND u.role = 'cp_product_media_writer'
          AND u.email_confirmed_at IS NOT NULL
    );
$function$;

REVOKE ALL ON FUNCTION
    cp_product_media.cleanup_actor()
FROM PUBLIC,anon,authenticated,service_role,
     authenticator,cp_product_media_writer;


-- Authorize only retired and unreferenced objects.

CREATE FUNCTION public.cp_media_cleanup_allowed(
    p_path text
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
    SELECT cp_product_media.cleanup_actor()
    AND EXISTS (
        SELECT 1
        FROM cp_product_media.retired_images r
        WHERE r.storage_path = p_path
          AND r.cleanup_after <= now()
    )
    AND NOT EXISTS (
        SELECT 1
        FROM public.product_images i
        WHERE i.storage_bucket = 'product-image-drafts'
          AND i.storage_path = p_path
    )
    AND NOT EXISTS (
        SELECT 1
        FROM cp_product_media.reservations r
        WHERE r.path = p_path
          AND r.expires_at > now()
    );
$function$;


-- Return a bounded cleanup batch.

CREATE FUNCTION public.cp_media_cleanup_batch()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
DECLARE
    v_rows jsonb;
BEGIN
    IF cp_product_media.cleanup_actor()
       IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Cleanup worker required'
            USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(
        jsonb_agg(q.storage_path),
        '[]'::jsonb
    )
    INTO v_rows
    FROM (
        SELECT r.storage_path
        FROM cp_product_media.retired_images r
        WHERE public.cp_media_cleanup_allowed(
            r.storage_path
        )
        AND (
            r.cleaned_at IS NULL
            OR EXISTS (
                SELECT 1
                FROM storage.objects o
                WHERE o.bucket_id = 'product-image-drafts'
                  AND o.name = r.storage_path
            )
        )
        ORDER BY r.cleanup_after,r.storage_path
        LIMIT 20
    ) q;

    RETURN v_rows;
END;
$function$;


-- Confirm cleanup only after Storage metadata is absent.

CREATE FUNCTION public.cp_media_cleanup_confirm(
    p_path text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
BEGIN
    IF public.cp_media_cleanup_allowed(p_path)
       IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Cleanup path not authorized'
            USING ERRCODE = '42501';
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended(
            'cp_retired_image:' || p_path,0
        )
    );

    IF public.cp_media_cleanup_allowed(p_path)
       IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Cleanup path changed';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM storage.objects
        WHERE bucket_id = 'product-image-drafts'
          AND name = p_path
    )
    THEN
        RETURN false;
    END IF;

    UPDATE cp_product_media.retired_images
    SET cleaned_at = clock_timestamp()
    WHERE storage_path = p_path;

    RETURN FOUND;
END;
$function$;


REVOKE ALL ON FUNCTION
    public.cp_media_cleanup_allowed(text),
    public.cp_media_cleanup_batch(),
    public.cp_media_cleanup_confirm(text)
FROM PUBLIC,anon,authenticated,service_role,
     authenticator,cp_product_media_writer;

GRANT EXECUTE ON FUNCTION
    public.cp_media_cleanup_allowed(text),
    public.cp_media_cleanup_batch(),
    public.cp_media_cleanup_confirm(text)
TO cp_product_media_writer;


-- Vendors cannot access retired objects.

ALTER POLICY cp_retired_product_image_fence
ON storage.objects
TO authenticated;


-- Writer remains restricted to upload or cleanup paths.

ALTER POLICY cp_product_media_writer_fence
ON storage.objects
USING (
    bucket_id = 'product-image-drafts'
    AND (
        (
            public.cp_media_writer_path_allowed(name)
            AND NOT public.cp_product_image_retired(name)
        )
        OR public.cp_media_cleanup_allowed(name)
    )
)
WITH CHECK (
    bucket_id = 'product-image-drafts'
    AND public.cp_media_writer_path_allowed(name)
    AND NOT public.cp_product_image_retired(name)
);


-- Replace the absolute delete restriction
-- with a retired-object-only restriction.

DROP POLICY cp_product_media_writer_no_delete
ON storage.objects;

CREATE POLICY cp_product_media_writer_delete_fence
ON storage.objects
AS RESTRICTIVE
FOR DELETE TO cp_product_media_writer
USING (
    bucket_id = 'product-image-drafts'
    AND public.cp_media_cleanup_allowed(name)
    AND archived_at IS NULL
    AND is_delete_marker IS FALSE
);

GRANT DELETE ON storage.objects
TO cp_product_media_writer;


CREATE POLICY cp_product_media_cleanup_read
ON storage.objects
FOR SELECT TO cp_product_media_writer
USING (
    bucket_id = 'product-image-drafts'
    AND public.cp_media_cleanup_allowed(name)
    AND archived_at IS NULL
    AND is_delete_marker IS FALSE
);

CREATE POLICY cp_product_media_cleanup_delete
ON storage.objects
FOR DELETE TO cp_product_media_writer
USING (
    bucket_id = 'product-image-drafts'
    AND public.cp_media_cleanup_allowed(name)
    AND archived_at IS NULL
    AND is_delete_marker IS FALSE
);

COMMIT;
