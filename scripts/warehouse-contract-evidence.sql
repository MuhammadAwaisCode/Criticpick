BEGIN READ ONLY;

-- Return every overload. Review definitions for embedded secrets before sharing.
SELECT p.oid::regprocedure AS signature, pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef, p.proconfig, p.proacl, pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prokind = 'f'
  AND (p.proname IN ('register_vendor_warehouse','list_vendor_warehouses',
       'cp_logistics_warehouse_options','cp_catalog_vendor_access')
       OR p.prosrc ILIKE '%vendor_warehouses%');

SELECT relrowsecurity, relforcerowsecurity, relacl, relowner::regrole
FROM pg_class WHERE oid = 'public.vendor_warehouses'::regclass;
SELECT * FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vendor_warehouses';
SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'vendor_warehouses' ORDER BY ordinal_position;
SELECT conrelid::regclass, conname, pg_get_constraintdef(oid) FROM pg_constraint
WHERE 'public.vendor_warehouses'::regclass IN (conrelid, confrelid);
SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'vendor_warehouses';
SELECT pg_get_triggerdef(oid) FROM pg_trigger
WHERE tgrelid = 'public.vendor_warehouses'::regclass AND NOT tgisinternal;
SELECT DISTINCT pg_describe_object(classid,objid,objsubid) AS dependent
FROM pg_depend WHERE refclassid = 'pg_class'::regclass
AND refobjid = 'public.vendor_warehouses'::regclass;
ROLLBACK;
