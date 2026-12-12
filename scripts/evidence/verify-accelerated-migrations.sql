-- Owner verification after applying the three reviewed migrations on staging.
BEGIN READ ONLY;
SELECT p.oid::regprocedure AS rpc,pg_get_userbyid(p.proowner) AS executor,p.prosecdef,p.proconfig,
 has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_executes,
 has_function_privilege('anon',p.oid,'EXECUTE') AS anonymous_executes,
 has_function_privilege('service_role',p.oid,'EXECUTE') AS service_executes
FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname IN
 ('cp_warehouse_page_v1','cp_warehouse_change_v1','cp_tax_drafts_v1','cp_save_tax_draft_v1','cp_regional_drafts_v1','cp_save_regional_draft_v1');
SELECT c.oid::regclass AS relation,c.relrowsecurity, r.rolname,
 has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS direct_table_access,
 has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE') AS direct_column_access
FROM pg_class c CROSS JOIN pg_roles r WHERE r.rolname IN ('authenticated','anon','service_role')
AND (c.relnamespace='cp_warehouse'::regnamespace AND c.relkind='r' OR c.oid IN
 ('cp_market.product_drafts'::regclass,'cp_market.tax_registration_drafts'::regclass));
SELECT rolname,rolcanlogin,rolsuper,rolbypassrls,has_schema_privilege(oid,'public','CREATE') AS can_create_public
FROM pg_roles WHERE rolname IN ('criticpick_vendor_executor','cp_warehouse_executor');
SELECT attname,has_column_privilege('cp_warehouse_executor','public.vendor_warehouses',attname,'UPDATE') AS can_update
FROM pg_attribute WHERE attrelid='public.vendor_warehouses'::regclass AND attnum>0 AND NOT attisdropped ORDER BY attnum;
SELECT code,commerce_enabled FROM cp_market.markets ORDER BY code;
ROLLBACK;
