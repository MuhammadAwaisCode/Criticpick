-- Read-only structural and count verification after migration.
SELECT jsonb_build_object(
 'markets',(SELECT jsonb_agg(to_jsonb(m) ORDER BY code) FROM cp_market.markets m),
 'vendor_requests',(SELECT count(*) FROM cp_market.vendor_access),
 'vendor_preferences',(SELECT count(*) FROM cp_market.vendor_preferences),
 'review_events',(SELECT count(*) FROM cp_market.review_events),
 'executor_create',has_schema_privilege('criticpick_vendor_executor','public','CREATE'),
 'rls_tables',(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cp_market' AND c.relkind='r' AND c.relrowsecurity),
 'functions',(SELECT jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner),'authenticated',has_function_privilege('authenticated',p.oid,'EXECUTE'),'anon',has_function_privilege('anon',p.oid,'EXECUTE'),'service_role',has_function_privilege('service_role',p.oid,'EXECUTE')) ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('cp_vendor_market_settings_v1','cp_vendor_market_request_v1','cp_vendor_primary_market_v1','cp_admin_market_review_v1'))
) AS market_foundation;
