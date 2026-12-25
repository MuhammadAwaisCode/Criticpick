-- Local migration draft.
-- Apply only after staging validation and explicit approval.

BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;

-- Verify existing database security before any changes.

DO $preflight$
DECLARE
    table_name text;
    definition text;
BEGIN
    IF to_regprocedure(
        'public.cp_affiliate_session_verified_v1()'
    ) IS NULL THEN
        RAISE EXCEPTION
            'Session authorization migration required';
    END IF;

    FOREACH table_name IN ARRAY ARRAY[
        'affiliates',
        'affiliate_links',
        'affiliate_coupons',
        'affiliate_subid_stats',
        'commissions',
        'payouts'
    ]
    LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM pg_class c
            JOIN pg_namespace n
                ON n.oid = c.relnamespace
            WHERE n.nspname = 'public'
              AND c.relname = table_name
              AND c.relrowsecurity
              AND NOT c.relforcerowsecurity
        ) THEN
            RAISE EXCEPTION
                'Unexpected RLS configuration: %',
                table_name;
        END IF;
    END LOOP;

    definition := replace(
        pg_get_functiondef(
            'public.cp_create_affiliate_product_link(uuid,text,uuid)'
            ::regprocedure
        ),
        chr(13),
        ''
    );

    IF md5(definition) IS DISTINCT FROM
        '199fa467be5eaa7ef52c4a403c68f315'
    THEN
        RAISE EXCEPTION
            'Affiliate link function changed. Review required';
    END IF;
END;
$preflight$;

-- Approved dashboard access requires both
-- current session verification and approved membership.

CREATE FUNCTION public.cp_affiliate_approved_session_v1()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT
        public.cp_affiliate_session_verified_v1()
        AND public.cp_affiliate_link_owner_active(
            auth.uid()
        );
$$;

REVOKE ALL ON FUNCTION
public.cp_affiliate_approved_session_v1()
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
public.cp_affiliate_approved_session_v1()
TO authenticated;

-- Pending applicants must retain access to their
-- own application status after verified login.
-- Existing permissive ownership policies remain intact.

CREATE POLICY cp_affiliate_verified_session
ON public.affiliates
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    (SELECT public.is_superadmin())
    OR
    (SELECT public.cp_affiliate_session_verified_v1())
)
WITH CHECK (
    (SELECT public.is_superadmin())
    OR
    (SELECT public.cp_affiliate_session_verified_v1())
);

-- Require approved membership and session verification
-- for affiliate operational and financial records.

DO $policies$
DECLARE
    table_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'affiliate_links',
        'affiliate_coupons',
        'affiliate_subid_stats',
        'commissions',
        'payouts'
    ]
    LOOP
        EXECUTE format(
            'CREATE POLICY cp_affiliate_verified_session
             ON public.%I
             AS RESTRICTIVE
             FOR ALL
             TO authenticated
             USING (
                 (SELECT public.is_superadmin())
                 OR
                 (SELECT public.cp_affiliate_approved_session_v1())
             )
             WITH CHECK (
                 (SELECT public.is_superadmin())
                 OR
                 (SELECT public.cp_affiliate_approved_session_v1())
             )',
            table_name
        );
    END LOOP;
END;
$policies$;

-- Existing SECURITY DEFINER link creation RPC must
-- independently enforce OTP session authorization.

DO $link_guard$
DECLARE
    definition text;
    original_guard text :=
        ' OR actor IS NULL OR public.cp_affiliate_link_owner_active(actor) IS DISTINCT FROM true THEN';

    verified_guard text :=
        ' OR actor IS NULL OR public.cp_affiliate_link_owner_active(actor) IS DISTINCT FROM true'
        || chr(10) ||
        ' OR public.cp_affiliate_session_verified_v1() IS DISTINCT FROM true THEN';
BEGIN
    definition := replace(
        pg_get_functiondef(
            'public.cp_create_affiliate_product_link(uuid,text,uuid)'
            ::regprocedure
        ),
        chr(13),
        ''
    );

    IF strpos(definition, original_guard) = 0
       OR (
           length(definition) -
           length(replace(
               definition,
               original_guard,
               ''
           ))
       ) <> length(original_guard)
    THEN
        RAISE EXCEPTION
            'Unexpected link authorization source';
    END IF;

    EXECUTE replace(
        definition,
        original_guard,
        verified_guard
    );
END;
$link_guard$;

REVOKE ALL ON FUNCTION
public.cp_create_affiliate_product_link(uuid, text, uuid)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
public.cp_create_affiliate_product_link(uuid, text, uuid)
TO authenticated;

-- Public referral resolver deliberately unchanged.
-- Shared customer/vendor tables deliberately unchanged.

COMMIT;
