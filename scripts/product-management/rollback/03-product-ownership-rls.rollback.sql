-- EMERGENCY ROLLBACK ONLY: PM-10A.3.
-- Restores weaker private-read authorization: explicit email confirmation is removed
-- from the affected RLS policies. Other authorization functions are not changed.
-- Requires explicit approval, correct database, and maintenance window.
-- Roll back 04 before 03. Never run as part of routine migration deployment.
BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $role$
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Expected postgres migration role; stop and review';
    END IF;
END;
$role$;

LOCK TABLE public.products IN ACCESS EXCLUSIVE MODE;

DO $guard$
DECLARE
    v_expected record;
BEGIN
    FOR v_expected IN SELECT * FROM (VALUES
        ('public.products'::regclass, 'cp_vendor_own_products_read', 'b9c596291ea631dd2feb7159a5d07ac8d439636440940bde6ee6b195138de534')
    ) AS expected(table_oid, policy_name, applied_hash)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
            WHERE c.oid = v_expected.table_oid AND c.relrowsecurity
              AND p.polname = v_expected.policy_name
              AND p.polcmd = 'r' AND p.polpermissive
              AND p.polroles = ARRAY[(SELECT oid FROM pg_roles WHERE rolname = 'authenticated')]
              AND p.polwithcheck IS NULL
              AND encode(sha256(convert_to(p.polqual::text, 'UTF8')), 'hex') = v_expected.applied_hash
        ) THEN
            RAISE EXCEPTION 'Applied policy % differs; rollback stopped', v_expected.policy_name;
        END IF;
    END LOOP;

    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p
        WHERE p.oid = to_regprocedure('public.cp_product_vendor_self_access()')
          AND pg_get_userbyid(p.proowner) = 'postgres'
          AND p.prosecdef AND p.provolatile = 's'
          AND p.pronargs = 0 AND p.prorettype = 'boolean'::regtype
          AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
          AND btrim(p.prosrc, E'\n\r\t ') = btrim($body$
    SELECT COALESCE(auth.jwt()->>'role' = 'authenticated', false)
       AND auth.uid() IS NOT NULL
       AND COALESCE(public.cp_catalog_vendor_access(auth.uid()), false);
$body$, E'\n\r\t ')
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
        RAISE EXCEPTION 'PM-10A.3 helper baseline differs; stop and review';
    END IF;
    IF EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.refclassid = 'pg_proc'::regclass
          AND d.refobjid = to_regprocedure('public.cp_product_vendor_self_access()')
          AND NOT (d.classid = 'pg_policy'::regclass AND d.objid IN (
              SELECT oid FROM pg_policy
              WHERE polrelid = 'public.products'::regclass
                AND polname = 'cp_vendor_own_products_read'
          ))
    ) THEN
        RAISE EXCEPTION 'Helper has other dependents; rollback 04 first and review dependencies';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_policy p
        WHERE p.polrelid = 'public.products'::regclass
          AND p.polname = 'products_read_approved'
          AND encode(sha256(convert_to(p.polqual::text, 'UTF8')), 'hex') = 'f001f58bcdee450b1f72afaa9b9098e16a7b843cc681d4cea95297ef64e1154e'
    ) THEN
        RAISE EXCEPTION 'Public policy differs; rollback stopped';
    END IF;
END;
$guard$;

ALTER POLICY cp_vendor_own_products_read ON public.products
USING (
    vendor_id = (SELECT auth.uid())
    AND currency = 'PKR'::text
    AND EXISTS (
        SELECT 1
        FROM public.vendors v
        JOIN public.profiles pr ON pr.id = v.id
        JOIN public.user_roles ur ON ur.user_id = v.id
        JOIN public.roles r ON r.id = ur.role_id
        WHERE v.id = (SELECT auth.uid())
          AND v.user_id = v.id
          AND v.is_approved IS TRUE
          AND v.account_status = 'active'::text
          AND pr.status = 'active'::text
          AND r.name::text = 'vendor'::text
    )
);

-- RESTRICT prevents deletion if another tracked dependent remains.
DROP FUNCTION public.cp_product_vendor_self_access() RESTRICT;

-- Verify the restored expression, not the original internal parse-tree hash.
-- Re-parsing an equivalent expression can change internal node metadata.
-- Use the original deparser visibility of public names, with pg_catalog first.
SET LOCAL search_path = pg_catalog, public, pg_temp;
DO $verify$
DECLARE
    v_expected record;
BEGIN
    FOR v_expected IN SELECT * FROM (VALUES
        ('public.products'::regclass, 'cp_vendor_own_products_read', $expr$((vendor_id = ( SELECT auth.uid() AS uid)) AND (currency = 'PKR'::text) AND (EXISTS ( SELECT 1 FROM (((vendors v JOIN profiles pr ON ((pr.id = v.id))) JOIN user_roles ur ON ((ur.user_id = v.id))) JOIN roles r ON ((r.id = ur.role_id))) WHERE ((v.id = ( SELECT auth.uid() AS uid)) AND (v.user_id = v.id) AND (v.is_approved IS TRUE) AND (v.account_status = 'active'::text) AND (pr.status = 'active'::text) AND ((r.name)::text = 'vendor'::text)))))$expr$)
    ) AS expected(table_oid, policy_name, original_expression)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
            WHERE c.oid = v_expected.table_oid AND c.relrowsecurity
              AND p.polname = v_expected.policy_name
              AND p.polcmd = 'r' AND p.polpermissive
              AND p.polroles = ARRAY[(SELECT oid FROM pg_roles WHERE rolname = 'authenticated')]
              AND p.polwithcheck IS NULL
              AND regexp_replace(pg_get_expr(p.polqual, p.polrelid), '[[:space:]]+', '', 'g')
                  = regexp_replace(v_expected.original_expression, '[[:space:]]+', '', 'g')
        ) THEN
            RAISE EXCEPTION 'Restored policy % verification failed; rollback stopped', v_expected.policy_name;
        END IF;
    END LOOP;

    IF to_regprocedure('public.cp_product_vendor_self_access()') IS NOT NULL THEN
        RAISE EXCEPTION 'Helper still exists';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_policy p
        WHERE p.polrelid = 'public.products'::regclass
          AND p.polname = 'products_read_approved'
          AND encode(sha256(convert_to(p.polqual::text, 'UTF8')), 'hex') = 'f001f58bcdee450b1f72afaa9b9098e16a7b843cc681d4cea95297ef64e1154e'
    ) THEN
        RAISE EXCEPTION 'Public policy verification failed';
    END IF;
END;
$verify$;

COMMIT;
