-- PM-10A.2: require confirmed email for the target vendor. Review before applying.
BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p
        WHERE p.oid = to_regprocedure('public.cp_catalog_vendor_access(uuid)')
          AND pg_get_userbyid(p.proowner) = 'postgres'
          AND p.prosecdef AND p.provolatile = 's'
          AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
          AND encode(sha256(convert_to(btrim(replace(pg_get_functiondef(p.oid), chr(13) || chr(10), chr(10)), chr(10)), 'UTF8')), 'hex') = 'faa0a7f19eeb20601a41bbd32cc30c65d1aced8a18d6c7d2ef2708581d13ee49'
          AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
          AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
          AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
          AND has_function_privilege('criticpick_catalog_executor', p.oid, 'EXECUTE')
          AND has_function_privilege('criticpick_logistics_executor', p.oid, 'EXECUTE')
          AND has_function_privilege('criticpick_vendor_executor', p.oid, 'EXECUTE')
          AND has_function_privilege('cp_warehouse_executor', p.oid, 'EXECUTE')
    ) THEN
        RAISE EXCEPTION 'Vendor authorization definition or privileges differ from expected baseline; stop and review';
    END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.cp_catalog_vendor_access(p_vendor_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
    SELECT
        COALESCE(
            auth.jwt()->>'role' = 'authenticated',
            false
        )
        AND (
            public.is_superadmin()
            OR COALESCE(
                auth.uid() = p_vendor_id,
                false
            )
        )
        AND EXISTS (
            SELECT 1
            FROM public.vendors v
            JOIN public.profiles p
                ON p.id = v.id
            JOIN auth.users u
                ON u.id = v.id
            JOIN public.user_roles ur
                ON ur.user_id = v.id
            JOIN public.roles r
                ON r.id = ur.role_id
            WHERE v.id = p_vendor_id
              AND v.user_id = v.id
              AND v.is_approved IS TRUE
              AND v.account_status = 'active'
              AND p.status = 'active'
              AND u.email_confirmed_at IS NOT NULL
              AND r.name = 'vendor'
        );
$function$;

DO $verify$
BEGIN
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
          AND has_function_privilege('criticpick_catalog_executor', p.oid, 'EXECUTE')
          AND has_function_privilege('criticpick_logistics_executor', p.oid, 'EXECUTE')
          AND has_function_privilege('criticpick_vendor_executor', p.oid, 'EXECUTE')
          AND has_function_privilege('cp_warehouse_executor', p.oid, 'EXECUTE')
    ) THEN
        RAISE EXCEPTION 'Vendor authorization definition or privileges differ from expected baseline; stop and review';
    END IF;
END;
$verify$;

COMMIT;
