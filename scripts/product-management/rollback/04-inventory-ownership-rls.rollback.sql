-- EMERGENCY ROLLBACK ONLY: PM-10A.4.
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

LOCK TABLE public.inventory, public.inventory_adjustments IN ACCESS EXCLUSIVE MODE;

DO $guard$
DECLARE
    v_expected record;
BEGIN
    FOR v_expected IN SELECT * FROM (VALUES
        ('public.inventory'::regclass, 'cp_vendor_own_inventory_read', 'deea311e7d81bd3d016378c59d3b237516d47638e2e52e0158e0b0d8ad3165a6'),
        ('public.inventory_adjustments'::regclass, 'cp_vendor_own_adjustments_read', '06fe6d41095bf962309737c5e323c224ab9fd9c7e2bab61c08c6aed1e11f0e90')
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
END;
$guard$;

ALTER POLICY cp_vendor_own_inventory_read ON public.inventory
USING (
    EXISTS (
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
    AND EXISTS (
        SELECT 1 FROM public.products p
        WHERE p.id = inventory.product_id
          AND p.vendor_id = (SELECT auth.uid())
          AND p.currency = 'PKR'::text
    )
);

ALTER POLICY cp_vendor_own_adjustments_read ON public.inventory_adjustments
USING (
    vendor_id = (SELECT auth.uid())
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
    AND EXISTS (
        SELECT 1 FROM public.products p
        WHERE p.id = inventory_adjustments.product_id
          AND p.vendor_id = (SELECT auth.uid())
          AND p.currency = 'PKR'::text
    )
);

-- Verify the restored expression, not the original internal parse-tree hash.
-- Re-parsing an equivalent expression can change internal node metadata.
-- Use the original deparser visibility of public names, with pg_catalog first.
SET LOCAL search_path = pg_catalog, public, pg_temp;
DO $verify$
DECLARE
    v_expected record;
BEGIN
    FOR v_expected IN SELECT * FROM (VALUES
        ('public.inventory'::regclass, 'cp_vendor_own_inventory_read', $expr$((EXISTS ( SELECT 1 FROM (((vendors v JOIN profiles pr ON ((pr.id = v.id))) JOIN user_roles ur ON ((ur.user_id = v.id))) JOIN roles r ON ((r.id = ur.role_id))) WHERE ((v.id = ( SELECT auth.uid() AS uid)) AND (v.user_id = v.id) AND (v.is_approved IS TRUE) AND (v.account_status = 'active'::text) AND (pr.status = 'active'::text) AND ((r.name)::text = 'vendor'::text)))) AND (EXISTS ( SELECT 1 FROM products p WHERE ((p.id = inventory.product_id) AND (p.vendor_id = ( SELECT auth.uid() AS uid)) AND (p.currency = 'PKR'::text)))))$expr$),
        ('public.inventory_adjustments'::regclass, 'cp_vendor_own_adjustments_read', $expr$((vendor_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1 FROM (((vendors v JOIN profiles pr ON ((pr.id = v.id))) JOIN user_roles ur ON ((ur.user_id = v.id))) JOIN roles r ON ((r.id = ur.role_id))) WHERE ((v.id = ( SELECT auth.uid() AS uid)) AND (v.user_id = v.id) AND (v.is_approved IS TRUE) AND (v.account_status = 'active'::text) AND (pr.status = 'active'::text) AND ((r.name)::text = 'vendor'::text)))) AND (EXISTS ( SELECT 1 FROM products p WHERE ((p.id = inventory_adjustments.product_id) AND (p.vendor_id = ( SELECT auth.uid() AS uid)) AND (p.currency = 'PKR'::text)))))$expr$)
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
END;
$verify$;

COMMIT;
