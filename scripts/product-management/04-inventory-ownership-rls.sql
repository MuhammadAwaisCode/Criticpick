-- PM-10A.4: enforce confirmed vendor identity in private inventory reads.
-- Requires PM-10A.2 and PM-10A.3. Baseline policy hashes are database-specific.
BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $guard$
DECLARE
    v_expected record;
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Expected postgres migration role; stop and review';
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

    FOR v_expected IN SELECT * FROM (VALUES
        ('public.inventory'::regclass, 'cp_vendor_own_inventory_read', 'f498560ea74f9050c971cc21c30ef66853770ab5ab7d4e9b42a3f4397bc94063'),
        ('public.inventory_adjustments'::regclass, 'cp_vendor_own_adjustments_read', '9bc784ac2897dfabe918c33ea8357d86f50d598057c1f40b3d5fe8ab84785345')
    ) AS expected(table_oid, policy_name, baseline_hash)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
            WHERE c.oid = v_expected.table_oid AND c.relrowsecurity
              AND p.polname = v_expected.policy_name
              AND p.polcmd = 'r' AND p.polpermissive
              AND p.polroles = ARRAY[(SELECT oid FROM pg_roles WHERE rolname = 'authenticated')]
              AND p.polwithcheck IS NULL
              AND encode(sha256(convert_to(p.polqual::text, 'UTF8')), 'hex') = v_expected.baseline_hash
        ) THEN
            RAISE EXCEPTION 'Policy % differs from reviewed baseline; stop and review', v_expected.policy_name;
        END IF;
    END LOOP;
END;
$guard$;

-- Preserve the product ownership check and PKR restriction on inventory.
ALTER POLICY cp_vendor_own_inventory_read ON public.inventory
USING (
    (SELECT public.cp_product_vendor_self_access())
    AND EXISTS (
        SELECT 1 FROM public.products p
        WHERE p.id = inventory.product_id
          AND p.vendor_id = (SELECT auth.uid())
          AND p.currency = 'PKR'
    )
);

-- Preserve both audit-record ownership and associated product ownership.
ALTER POLICY cp_vendor_own_adjustments_read ON public.inventory_adjustments
USING (
    vendor_id = (SELECT auth.uid())
    AND (SELECT public.cp_product_vendor_self_access())
    AND EXISTS (
        SELECT 1 FROM public.products p
        WHERE p.id = inventory_adjustments.product_id
          AND p.vendor_id = (SELECT auth.uid())
          AND p.currency = 'PKR'
    )
);

DO $verify$
DECLARE
    v_expected record;
BEGIN
    FOR v_expected IN SELECT * FROM (VALUES
        ('public.inventory'::regclass, 'cp_vendor_own_inventory_read'),
        ('public.inventory_adjustments'::regclass, 'cp_vendor_own_adjustments_read')
    ) AS expected(table_oid, policy_name)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
            WHERE c.oid = v_expected.table_oid AND c.relrowsecurity
              AND p.polname = v_expected.policy_name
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
            RAISE EXCEPTION 'Policy % verification failed', v_expected.policy_name;
        END IF;
    END LOOP;
END;
$verify$;

COMMIT;
