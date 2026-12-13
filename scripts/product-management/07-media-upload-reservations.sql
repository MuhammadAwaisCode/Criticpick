BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
    IF current_user <> 'postgres'
       OR NOT EXISTS (
           SELECT 1 FROM pg_roles
           WHERE rolname = 'cp_product_media_writer'
             AND NOT rolcanlogin
             AND NOT rolsuper
             AND NOT rolbypassrls
             AND NOT rolinherit
       )
    THEN
        RAISE EXCEPTION 'Restricted writer baseline invalid';
    END IF;

    IF pg_has_role(
        'authenticator',
        'cp_product_media_writer',
        'MEMBER'
    ) OR EXISTS (
        SELECT 1 FROM auth.users
        WHERE role = 'cp_product_media_writer'
    ) THEN
        RAISE EXCEPTION 'Writer must remain inactive';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_class
        WHERE oid = 'storage.objects'::regclass
          AND relrowsecurity
    ) THEN
        RAISE EXCEPTION 'Storage RLS required';
    END IF;
END;
$guard$;

CREATE SCHEMA cp_product_media;

REVOKE ALL ON SCHEMA cp_product_media
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_product_media_writer;

CREATE TABLE cp_product_media.writer_binding (
    singleton boolean PRIMARY KEY CHECK (singleton),
    writer_id uuid
);

INSERT INTO cp_product_media.writer_binding(singleton)
VALUES (true);

CREATE TABLE cp_product_media.reservations (
    path text PRIMARY KEY,
    vendor_id uuid NOT NULL,
    product_id uuid NOT NULL,
    reserved_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    CHECK (expires_at > reserved_at)
);

CREATE INDEX media_reservations_vendor_time
ON cp_product_media.reservations(vendor_id, reserved_at);

CREATE INDEX media_reservations_product_expiry
ON cp_product_media.reservations(product_id, expires_at);

ALTER TABLE cp_product_media.writer_binding
ENABLE ROW LEVEL SECURITY;

ALTER TABLE cp_product_media.reservations
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA cp_product_media
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_product_media_writer;

CREATE FUNCTION public.cp_reserve_product_image(
    p_product_id uuid,
    p_image_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_path text;
    v_now timestamptz := clock_timestamp();
BEGIN
    IF auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
       OR v_actor IS NULL
       OR p_product_id IS NULL
       OR p_image_id IS NULL
       OR public.cp_catalog_vendor_access(v_actor)
          IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Authorized vendor required'
            USING ERRCODE = '42501';
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended(
            'cp_product_media:' || v_actor::text, 0
        )
    );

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

    v_now := clock_timestamp();

    v_path := v_actor::text || '/' ||
              p_product_id::text || '/' ||
              p_image_id::text || '.webp';

    IF EXISTS (
        SELECT 1 FROM cp_product_media.reservations
        WHERE path = v_path
          AND expires_at > v_now
    ) THEN
        RETURN v_path;
    END IF;

    IF EXISTS (
        SELECT 1 FROM cp_product_media.reservations
        WHERE path = v_path
    ) THEN
        RAISE EXCEPTION 'Upload reservation expired';
    END IF;

    IF (
        SELECT count(*)
        FROM cp_product_media.reservations
        WHERE vendor_id = v_actor
          AND reserved_at > v_now - interval '1 hour'
    ) >= 30 OR (
        SELECT count(*)
        FROM cp_product_media.reservations
        WHERE vendor_id = v_actor
          AND reserved_at > v_now - interval '1 day'
    ) >= 150 THEN
        RAISE EXCEPTION 'Upload quota exceeded';
    END IF;

    IF (
        SELECT count(*) FROM public.product_images
        WHERE product_id = p_product_id
    ) + (
        SELECT count(*)
        FROM cp_product_media.reservations r
        WHERE r.product_id = p_product_id
          AND r.expires_at > v_now
          AND NOT EXISTS (
              SELECT 1 FROM public.product_images i
              WHERE i.storage_bucket = 'product-image-drafts'
                AND i.storage_path = r.path
          )
    ) >= 10 THEN
        RAISE EXCEPTION 'Maximum ten product images';
    END IF;

    INSERT INTO cp_product_media.reservations
    VALUES (
        v_path, v_actor, p_product_id,
        v_now, v_now + interval '1 hour'
    );

    RETURN v_path;
END;
$function$;

CREATE FUNCTION public.cp_media_writer_path_allowed(
    p_path text
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
    SELECT COALESCE(
        auth.jwt()->>'role' = 'cp_product_media_writer',
        false
    )
    AND EXISTS (
        SELECT 1
        FROM cp_product_media.writer_binding b
        JOIN auth.users u ON u.id = b.writer_id
        WHERE b.singleton
          AND b.writer_id = auth.uid()
          AND u.role = 'cp_product_media_writer'
          AND u.email_confirmed_at IS NOT NULL
    )
    AND EXISTS (
        SELECT 1
        FROM cp_product_media.reservations r
        JOIN public.products p ON p.id = r.product_id
        JOIN public.vendors v ON v.id = r.vendor_id
        JOIN public.profiles pr ON pr.id = v.id
        JOIN auth.users u ON u.id = v.id
        WHERE r.path = p_path
          AND r.expires_at > now()
          AND p.vendor_id = r.vendor_id
          AND p.currency = 'PKR'
          AND p.is_approved IS FALSE
          AND v.user_id = v.id
          AND v.is_approved IS TRUE
          AND v.account_status = 'active'
          AND pr.status = 'active'
          AND u.email_confirmed_at IS NOT NULL
          AND EXISTS (
              SELECT 1
              FROM public.user_roles ur
              JOIN public.roles ro ON ro.id = ur.role_id
              WHERE ur.user_id = v.id
                AND ro.name = 'vendor'
          )
    );
$function$;

CREATE FUNCTION public.cp_media_writer_object_identity(
    p_path text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
    IF public.cp_media_writer_path_allowed(p_path)
       IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Reserved writer path required'
            USING ERRCODE = '42501';
    END IF;

    RETURN public.cp_product_image_object_identity(p_path);
END;
$function$;

CREATE FUNCTION public.cp_media_writer_record_validation(
    p_path text,
    p_identity jsonb,
    p_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
    IF public.cp_media_writer_path_allowed(p_path)
       IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Reserved writer path required'
            USING ERRCODE = '42501';
    END IF;

    PERFORM 1
    FROM public.products p
    JOIN cp_product_media.reservations r
      ON r.product_id = p.id
    WHERE r.path = p_path
      AND p.vendor_id = r.vendor_id
      AND p.is_approved IS FALSE
      AND p.currency = 'PKR'
    FOR NO KEY UPDATE OF p;

    IF NOT FOUND
       OR public.cp_media_writer_path_allowed(p_path)
          IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Editable draft required'
            USING ERRCODE = '42501';
    END IF;

    IF p_identity IS NULL
       OR p_identity IS DISTINCT FROM
          public.cp_product_image_object_identity(p_path)
       OR p_sha256 IS NULL
       OR p_sha256 COLLATE "C" !~ '^[0-9a-f]{64}$'
    THEN
        RAISE EXCEPTION 'Invalid validation receipt';
    END IF;

    INSERT INTO public.product_image_validation_receipts (
        storage_path, object_identity, sha256_hex
    )
    VALUES (p_path, p_identity, p_sha256)
    ON CONFLICT (storage_path) DO UPDATE SET
        object_identity = excluded.object_identity,
        sha256_hex = excluded.sha256_hex,
        validated_at = clock_timestamp();

    RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION
    public.cp_reserve_product_image(uuid,uuid),
    public.cp_media_writer_path_allowed(text),
    public.cp_media_writer_object_identity(text),
    public.cp_media_writer_record_validation(text,jsonb,text)
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_product_media_writer;

GRANT EXECUTE ON FUNCTION
    public.cp_reserve_product_image(uuid,uuid)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.cp_media_writer_path_allowed(text),
    public.cp_media_writer_object_identity(text),
    public.cp_media_writer_record_validation(text,jsonb,text)
TO cp_product_media_writer;

GRANT USAGE ON SCHEMA public, storage
TO cp_product_media_writer;

GRANT SELECT, INSERT ON storage.objects
TO cp_product_media_writer;

CREATE POLICY cp_product_media_writer_fence
ON storage.objects AS RESTRICTIVE
FOR ALL TO cp_product_media_writer
USING (
    bucket_id = 'product-image-drafts'
    AND public.cp_media_writer_path_allowed(name)
)
WITH CHECK (
    bucket_id = 'product-image-drafts'
    AND public.cp_media_writer_path_allowed(name)
);

CREATE POLICY cp_product_media_writer_read
ON storage.objects
FOR SELECT TO cp_product_media_writer
USING (
    bucket_id = 'product-image-drafts'
    AND archived_at IS NULL
    AND is_delete_marker IS FALSE
    AND public.cp_media_writer_path_allowed(name)
);

CREATE POLICY cp_product_media_writer_insert
ON storage.objects
FOR INSERT TO cp_product_media_writer
WITH CHECK (
    bucket_id = 'product-image-drafts'
    AND public.cp_media_writer_path_allowed(name)
);

CREATE POLICY cp_product_media_writer_no_update
ON storage.objects AS RESTRICTIVE
FOR UPDATE TO cp_product_media_writer
USING (false)
WITH CHECK (false);

CREATE POLICY cp_product_media_writer_no_delete
ON storage.objects AS RESTRICTIVE
FOR DELETE TO cp_product_media_writer
USING (false);

DO $verify$
BEGIN
    IF has_any_column_privilege(
        'cp_product_media_writer',
        'storage.objects', 'UPDATE'
    ) OR has_table_privilege(
        'cp_product_media_writer',
        'storage.objects', 'DELETE,TRUNCATE'
    ) OR has_any_column_privilege(
        'cp_product_media_writer',
        'public.product_image_validation_receipts',
        'SELECT,INSERT,UPDATE'
    ) OR has_table_privilege(
        'cp_product_media_writer',
        'public.product_image_validation_receipts',
        'DELETE,TRUNCATE'
    ) OR pg_has_role(
        'authenticator',
        'cp_product_media_writer',
        'MEMBER'
    ) THEN
        RAISE EXCEPTION 'Unexpected writer privileges';
    END IF;
END;
$verify$;

COMMIT;
