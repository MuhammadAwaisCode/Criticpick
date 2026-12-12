-- Read-only post-install checks. No customer or credential data.
select p.oid::regprocedure as signature,p.prosecdef,p.proconfig,
 has_function_privilege('anon',p.oid,'execute') as anonymous_execute,
 has_function_privilege('authenticated',p.oid,'execute') as authenticated_execute,
 has_function_privilege('cp_avatar_writer',p.oid,'execute') as writer_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where (n.nspname='public' and (p.proname like 'cp_vendor_avatar_%' or p.proname like 'cp_avatar_%'
 or p.proname in ('cp_vendor_account_section','cp_vendor_save_account_section','cp_vendor_active_categories'))) or n.nspname='cp_vendor_account';
select id,public,file_size_limit,allowed_mime_types from storage.buckets where id='vendor-account-avatars';
select relname,relrowsecurity from pg_class where relnamespace='cp_vendor_account'::regnamespace;
select policyname,roles,cmd,permissive from pg_policies where schemaname='storage' and tablename='objects';
select rolname,rolsuper,rolbypassrls,rolcanlogin from pg_roles where rolname='cp_avatar_writer';
-- Inspect effective grants inherited from PUBLIC before provisioning a writer credential.
select n.nspname,c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
where c.relkind in ('r','p') and n.nspname in ('public','storage','cp_vendor_account')
and (has_table_privilege('cp_avatar_writer',c.oid,'INSERT') or has_table_privilege('cp_avatar_writer',c.oid,'DELETE')
or has_table_privilege('cp_avatar_writer',c.oid,'UPDATE'));