
BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
    IF to_regclass('cp_store_assets.assets') IS NULL
       OR NOT EXISTS (
           SELECT 1 FROM storage.buckets
           WHERE id = 'vendor-store-assets'
           AND public = false
       )
       OR NOT EXISTS (
           SELECT 1 FROM pg_class
           WHERE oid = 'storage.objects'::regclass
           AND relrowsecurity
       )
    THEN
        RAISE EXCEPTION 'Branding security prerequisites missing';
    END IF;
END $$;

CREATE VIEW cp_store_assets.public_branding AS
SELECT
    v.store_slug,
    a.kind,
    a.path,
    a.sha256,
    a.byte_size
FROM cp_store_assets.assets a
JOIN public.vendors v ON v.id = a.vendor_id
JOIN public.profiles p ON p.id = v.user_id
JOIN auth.users u ON u.id = v.user_id
WHERE a.state = 'current'
AND v.id = v.user_id
AND v.is_approved IS TRUE
AND v.account_status = 'active'
AND p.status = 'active'
AND u.email_confirmed_at IS NOT NULL
AND length(v.store_slug) <= 100
AND v.store_slug COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
AND a.kind IN ('logo', 'banner', 'favicon')
AND a.sha256 ~ '^[0-9a-f]{64}$'
AND a.byte_size BETWEEN 1 AND 3145728
AND EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = v.id
    AND r.name = 'vendor'
);

REVOKE ALL ON cp_store_assets.public_branding
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_store_asset_writer;

CREATE FUNCTION public.cp_public_store_asset(
    p_slug text,
    p_kind text
)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT jsonb_build_object(
        'path', path,
        'sha256', sha256,
        'size', byte_size
    )
    FROM cp_store_assets.public_branding
    WHERE store_slug = p_slug
      AND kind = p_kind;
$$;

CREATE FUNCTION public.cp_public_store_asset_allowed(
    p_path text
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM cp_store_assets.public_branding
        WHERE path = p_path
    );
$$;

REVOKE ALL ON FUNCTION
    public.cp_public_store_asset(text,text),
    public.cp_public_store_asset_allowed(text)
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_store_asset_writer;

GRANT EXECUTE ON FUNCTION
    public.cp_public_store_asset(text,text)
TO anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.cp_public_store_asset_allowed(text)
TO anon;

ALTER POLICY cp_store_assets_anon_private
ON storage.objects
USING (
    bucket_id <> 'vendor-store-assets'
    OR public.cp_public_store_asset_allowed(name)
);

CREATE POLICY cp_store_assets_public_read
ON storage.objects
FOR SELECT TO anon
USING (
    bucket_id = 'vendor-store-assets'
    AND public.cp_public_store_asset_allowed(name)
);

COMMIT;
