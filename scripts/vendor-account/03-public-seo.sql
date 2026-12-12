
BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.cp_public_store_seo_v1(
    p_slug text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT COALESCE((
        SELECT jsonb_object_agg(
            f.key,
            s.fields -> f.key
        )
        FROM (
            VALUES
                ('metaTitle', 70),
                ('metaDescription', 160),
                ('metaKeywords', 500),
                ('facebookUrl', 500),
                ('instagramUrl', 500),
                ('tiktokUrl', 500),
                ('youtubeUrl', 500),
                ('twitterUrl', 500)
        ) AS f(key, max_length)
        WHERE jsonb_typeof(s.fields -> f.key) = 'string'
        AND char_length(s.fields ->> f.key) <= f.max_length
    ), '{}'::jsonb)
    FROM public.vendors v
    JOIN public.profiles p ON p.id = v.user_id
    JOIN auth.users u ON u.id = v.user_id
    LEFT JOIN cp_vendor_account.settings s
        ON s.vendor_id = v.id
        AND s.section = 'seo'
    WHERE v.store_slug = p_slug
    AND char_length(p_slug) BETWEEN 1 AND 100
    AND p_slug COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    AND v.id = v.user_id
    AND v.is_approved IS TRUE
    AND v.account_status = 'active'
    AND p.status = 'active'
    AND u.email_confirmed_at IS NOT NULL
    AND EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        WHERE ur.user_id = v.id
        AND r.name = 'vendor'
    );
$$;

REVOKE ALL ON FUNCTION
    public.cp_public_store_seo_v1(text)
FROM PUBLIC, anon, authenticated, service_role,
     authenticator;

GRANT EXECUTE ON FUNCTION
    public.cp_public_store_seo_v1(text)
TO anon, authenticated;

COMMIT;
