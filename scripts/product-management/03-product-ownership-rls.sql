-- PM-10A.3: enforce confirmed vendor identity in private product reads.
-- Review before applying. The policy baseline is specific to the audited DB.
BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Expected postgres migration role; stop and review';
    END IF;

    IF to_regprocedure('public.cp_product_vendor_self_access()') IS NOT NULL THEN
        RAISE EXCEPTION 'Proposed helper already exists; stop and review';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p
        WHERE p.oid = to_regprocedure('public.cp_catalog_vendor_access(uuid)')
          AND pg_get_userbyid(p.proowner) = 'postgres'
          AND p.prosecdef AND p.provolatile = 's'
          AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
          AND encode(sha256(convert_to(btrim(replace(pg_get_functiondef(p.oid), chr(13) || chr(10), chr(10)), chr(10)), 'UTF8')), 'hex') = '9d013e4aa22d8c7d969863cc306565a1f8eedd5227860c211c595c82e6d1fa1a'
          AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
          AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
          AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
    ) THEN
        RAISE EXCEPTION 'PM-10A.2 authorization baseline differs; stop and review';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policy p
        JOIN pg_class c ON c.oid = p.polrelid
        WHERE c.oid = 'public.products'::regclass
          AND c.relrowsecurity
          AND p.polname = 'cp_vendor_own_products_read'
          AND p.polcmd = 'r' AND p.polpermissive
          AND p.polroles = ARRAY[(SELECT oid FROM pg_roles WHERE rolname = 'authenticated')]
          AND p.polwithcheck IS NULL
          AND encode(sha256(convert_to(p.polqual::text, 'UTF8')), 'hex') = '072ad2f9d853df37bcfef02c145bbf61c1baef9f89d97e5284be146fbf8f587f'
    ) THEN
        RAISE EXCEPTION 'Product ownership policy differs from reviewed baseline; stop and review';
    END IF;
END;
$guard$;

-- The helper exposes only a boolean about the caller's own vendor account.
-- It cannot accept a target vendor ID, and does not expose auth.users records.
CREATE FUNCTION public.cp_product_vendor_self_access()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
    SELECT COALESCE(auth.jwt()->>'role' = 'authenticated', false)
       AND auth.uid() IS NOT NULL
       AND COALESCE(public.cp_catalog_vendor_access(auth.uid()), false);
$function$;

REVOKE ALL ON FUNCTION public.cp_product_vendor_self_access()
FROM PUBLIC, anon, authenticated, service_role, authenticator;
GRANT EXECUTE ON FUNCTION public.cp_product_vendor_self_access()
TO authenticated;

-- Preserve explicit ownership and PKR scope. Public product reads stay unchanged.
ALTER POLICY cp_vendor_own_products_read ON public.products
USING (
    vendor_id = (SELECT auth.uid())
    AND currency = 'PKR'
    AND (SELECT public.cp_product_vendor_self_access())
);

DO $verify$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p
        WHERE p.oid = to_regprocedure('public.cp_product_vendor_self_access()')
          AND pg_get_userbyid(p.proowner) = 'postgres'
          AND p.prosecdef AND p.provolatile = 's'
          AND p.pronargs = 0 AND p.prorettype = 'boolean'::regtype
          AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
          AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
          AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
          AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
          AND NOT EXISTS (
              SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
              WHERE a.grantee <> p.proowner
                AND (a.grantee <> (SELECT oid FROM pg_roles WHERE rolname = 'authenticated')
                     OR a.privilege_type <> 'EXECUTE' OR a.is_grantable)
          )
    ) THEN
        RAISE EXCEPTION 'Self-only helper security verification failed';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policy p
        JOIN pg_class c ON c.oid = p.polrelid
        WHERE c.oid = 'public.products'::regclass
          AND c.relrowsecurity
          AND p.polname = 'cp_vendor_own_products_read'
          AND p.polcmd = 'r' AND p.polpermissive
          AND p.polroles = ARRAY[(SELECT oid FROM pg_roles WHERE rolname = 'authenticated')]
          AND p.polwithcheck IS NULL
          AND EXISTS (
              SELECT 1 FROM pg_depend d
              WHERE d.classid = 'pg_policy'::regclass AND d.objid = p.oid
                AND d.refclassid = 'pg_proc'::regclass
                AND d.refobjid = to_regprocedure('public.cp_product_vendor_self_access()')
          )
    ) THEN
        RAISE EXCEPTION 'Product ownership policy verification failed';
    END IF;
END;
$verify$;

COMMIT;
