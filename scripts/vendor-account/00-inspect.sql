-- Manual, read-only. No application rows or credentials.
select p.oid::regprocedure as signature, p.prosecdef, p.proconfig,
       has_function_privilege('authenticated',p.oid,'execute') as authenticated_execute,
       pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('cp_vendor_store_settings','cp_vendor_save_store_settings');

select table_name,column_name,data_type,is_nullable,column_default,
       has_column_privilege('authenticated',format('public.%I',table_name),column_name,'select') as readable
from information_schema.columns where table_schema='public'
and table_name in ('vendor_store_settings','notifications') order by table_name,ordinal_position;

select tablename,policyname,roles,cmd,qual,with_check from pg_policies
where schemaname='public' and tablename in ('vendor_store_settings','notifications','vendors');
select count(*) as settings_rows from public.vendor_store_settings;
select count(*) as notification_rows from public.notifications;
select conname,pg_get_constraintdef(oid) from pg_constraint where conrelid='public.vendor_store_settings'::regclass;
select indexdef from pg_indexes where schemaname='public' and tablename='vendor_store_settings';
-- Return type and visibility boundary needed before connecting seller-specific content
-- to the existing public product surface.
select p.oid::regprocedure,pg_get_function_result(p.oid),p.prosecdef,p.proconfig,pg_get_functiondef(p.oid)
from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='cp_public_storefront';
