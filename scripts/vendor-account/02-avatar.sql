begin;
-- Requires 01, Supabase Storage and an unused bucket/role name. Abort on collision.
do $$ begin
  if not exists(select 1 from pg_catalog.pg_class where oid='storage.objects'::regclass and relrowsecurity)
  then raise exception 'Storage object RLS must be enabled'; end if;
end $$;
create role cp_avatar_writer nologin noinherit nobypassrls;
grant cp_avatar_writer to authenticator;
grant usage on schema storage,public to cp_avatar_writer;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('vendor-account-avatars','vendor-account-avatars',false,3145728,array['image/webp']);
create table cp_vendor_account.avatar (
  path text primary key, vendor_id uuid not null references public.vendors(id),
  previous text, state text not null check(state in ('pending','current','retired')),
  created_at timestamptz not null default now()
);
create unique index cp_vendor_single_avatar on cp_vendor_account.avatar(vendor_id) where state='current';
alter table cp_vendor_account.avatar enable row level security;
revoke all on cp_vendor_account.avatar from public,anon,authenticated,cp_avatar_writer;
create function public.cp_vendor_avatar_path() returns text language sql stable security definer
set search_path=pg_catalog,pg_temp as $$
 select a.path from cp_vendor_account.avatar a join public.vendors v on v.id=a.vendor_id
 where a.vendor_id=auth.uid() and v.user_id=auth.uid() and v.is_approved and v.account_status='active'
 and exists(select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null)
 and a.state='current' and exists(select 1 from public.profiles p join public.user_roles ur on ur.user_id=p.id
 join public.roles r on r.id=ur.role_id where p.id=auth.uid() and p.status='active' and r.name='vendor')
$$;
create function public.cp_vendor_avatar_begin() returns text language plpgsql security definer
set search_path=pg_catalog,pg_temp as $$
declare actor uuid:=cp_vendor_account.owner_id(); target text:=actor::text||'/'||gen_random_uuid()::text||'.webp';
begin
 perform pg_advisory_xact_lock(hashtextextended(actor::text,0));
 if (select count(*) from cp_vendor_account.avatar where vendor_id=actor and state='pending' and created_at>=now()-interval '1 hour') >= 10
 then raise exception 'Too many pending avatar uploads'; end if;
 insert into cp_vendor_account.avatar(path,vendor_id,previous,state) values(target,actor,public.cp_vendor_avatar_path(),'pending');
 return target;
end $$;
create function public.cp_vendor_avatar_confirm(p_path text) returns text language plpgsql security definer
set search_path=pg_catalog,pg_temp as $$
declare actor uuid:=cp_vendor_account.owner_id(); candidate cp_vendor_account.avatar;
begin
 perform pg_advisory_xact_lock(hashtextextended(actor::text,0));
 select * into strict candidate from cp_vendor_account.avatar where vendor_id=actor and path=p_path for update;
 if candidate.state='current' then return p_path; end if;
 if candidate.state<>'pending' or candidate.created_at<now()-interval '1 hour' or
 candidate.previous is distinct from public.cp_vendor_avatar_path() then raise serialization_failure; end if;
 if not exists(select 1 from storage.objects where bucket_id='vendor-account-avatars' and name=p_path) then raise no_data_found; end if;
 update cp_vendor_account.avatar set state='retired' where vendor_id=actor and state='current';
 update cp_vendor_account.avatar set state='current' where path=p_path;
 return p_path;
end $$;
create function public.cp_avatar_object_allowed(p_path text,p_cleanup boolean) returns boolean language sql stable security definer
set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from cp_vendor_account.avatar where path=p_path and
 case when p_cleanup then state='retired' or (state='pending' and created_at<now()-interval '1 day')
 else state='pending' and created_at>=now()-interval '1 hour' end)
$$;
create function public.cp_avatar_cleanup_candidates() returns setof text language sql stable security definer
set search_path=pg_catalog,pg_temp as $$
 select a.path from cp_vendor_account.avatar a join storage.objects o on o.name=a.path and o.bucket_id='vendor-account-avatars'
 where public.cp_avatar_object_allowed(a.path,true) order by a.created_at,a.path limit 100
$$;
revoke all on function public.cp_vendor_avatar_path(),public.cp_vendor_avatar_begin(),public.cp_vendor_avatar_confirm(text),
public.cp_avatar_object_allowed(text,boolean),public.cp_avatar_cleanup_candidates() from public,anon,authenticated;
grant execute on function public.cp_vendor_avatar_path(),public.cp_vendor_avatar_begin(),public.cp_vendor_avatar_confirm(text) to authenticated;
grant execute on function public.cp_avatar_object_allowed(text,boolean),public.cp_avatar_cleanup_candidates() to cp_avatar_writer;
grant select,insert,delete on storage.objects to cp_avatar_writer;
-- Restrictive fences keep any pre-existing permissive ordinary-client policies from granting raw avatar writes.
create policy cp_avatar_no_raw_insert on storage.objects as restrictive for insert to authenticated,anon with check(bucket_id<>'vendor-account-avatars');
create policy cp_avatar_no_raw_update on storage.objects as restrictive for update to authenticated,anon using(bucket_id<>'vendor-account-avatars') with check(bucket_id<>'vendor-account-avatars');
create policy cp_avatar_no_raw_delete on storage.objects as restrictive for delete to authenticated,anon using(bucket_id<>'vendor-account-avatars');
create policy cp_avatar_anon_private on storage.objects as restrictive for select to anon using(bucket_id<>'vendor-account-avatars');
create policy cp_avatar_owner_fence on storage.objects as restrictive for select to authenticated using(bucket_id<>'vendor-account-avatars' or name=(select public.cp_vendor_avatar_path()));
create policy cp_avatar_owner_read on storage.objects for select to authenticated using(bucket_id='vendor-account-avatars' and name=(select public.cp_vendor_avatar_path()));
create policy cp_avatar_writer_scope on storage.objects as restrictive for all to cp_avatar_writer using(bucket_id='vendor-account-avatars' and public.cp_avatar_object_allowed(name,true)) with check(bucket_id='vendor-account-avatars' and public.cp_avatar_object_allowed(name,false));
create policy cp_avatar_normalized_insert on storage.objects for insert to cp_avatar_writer with check(bucket_id='vendor-account-avatars' and public.cp_avatar_object_allowed(name,false));
create policy cp_avatar_cleanup_read on storage.objects for select to cp_avatar_writer using(bucket_id='vendor-account-avatars' and public.cp_avatar_object_allowed(name,true));
create policy cp_avatar_cleanup_delete on storage.objects for delete to cp_avatar_writer using(bucket_id='vendor-account-avatars' and public.cp_avatar_object_allowed(name,true));
commit;
-- Recovery: stop the upload endpoint, revoke role membership from authenticator, retain private bucket/records.
-- Cleanup with the scoped credential: call cp_avatar_cleanup_candidates(), then Storage remove(paths).
-- Never delete storage.objects metadata with SQL.