-- Apply once in an isolated copy first. Requires the existing session and Vendor schema.
begin;
do $$ begin
  perform v.id,v.user_id,v.is_approved,v.account_status,p.status,u.email_confirmed_at,ur.role_id,r.name
    from public.vendors v join public.profiles p on p.id=v.user_id join auth.users u on u.id=p.id
    join public.user_roles ur on ur.user_id=p.id join public.roles r on r.id=ur.role_id limit 0;
  perform c.id,c.name,c.slug,c.parent_id,c.is_active from public.categories c limit 0;
end $$;
create schema cp_vendor_account;
revoke all on schema cp_vendor_account from public, anon, authenticated;
create function cp_vendor_account.owner_id() returns uuid
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare actor uuid := auth.uid();
begin
  if actor is null or not exists (
    select 1 from public.vendors v join public.profiles p on p.id=v.user_id
    join auth.users u on u.id=p.id
    join public.user_roles ur on ur.user_id=p.id join public.roles r on r.id=ur.role_id
    where v.id=actor and v.user_id=actor and v.is_approved and v.account_status='active'
      and p.status='active' and u.email_confirmed_at is not null and r.name='vendor'
  ) then raise insufficient_privilege; end if;
  return actor;
end $$;

create table cp_vendor_account.settings (
  vendor_id uuid not null references public.vendors(id), section text not null check(section in ('profile','seo','policies')),
  revision integer not null check(revision >= 0), fields jsonb not null check(jsonb_typeof(fields)='object'),
  primary key(vendor_id,section)
);
alter table cp_vendor_account.settings enable row level security;
revoke all on cp_vendor_account.settings from public, anon, authenticated;

create function public.cp_vendor_account_section(p_section text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid := cp_vendor_account.owner_id(); saved cp_vendor_account.settings;
begin
  if p_section is null or p_section not in ('profile','seo','policies') then raise invalid_parameter_value; end if;
  insert into cp_vendor_account.settings values(actor,p_section,0,'{}') on conflict do nothing;
  select * into strict saved from cp_vendor_account.settings where vendor_id=actor and section=p_section;
  return to_jsonb(saved);
end $$;

create function public.cp_vendor_save_account_section(p_section text,p_revision integer,p_fields jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid := cp_vendor_account.owner_id(); limits jsonb; k text; v text; domain_pattern text;
saved cp_vendor_account.settings;
begin
  limits := case p_section
    when 'profile' then '{"contactName":120,"phone":24,"city":100,"country":100}'::jsonb
    when 'seo' then '{"metaTitle":70,"metaDescription":160,"metaKeywords":500,"facebookUrl":500,"instagramUrl":500,"tiktokUrl":500,"youtubeUrl":500,"twitterUrl":500}'::jsonb
    when 'policies' then '{"returnPolicyDetails":4000,"warrantyDetails":4000,"termsAndConditions":4000}'::jsonb end;
  if limits is null or p_revision is null or p_revision<0 or jsonb_typeof(p_fields) is distinct from 'object'
    then raise invalid_parameter_value; end if;
  if p_section='policies' and not p_fields @> '{"acceptReturns":true,"returnWindowDays":7}' then raise invalid_parameter_value; end if;
  if exists(select 1 from jsonb_object_keys(p_fields) key where not limits ? key
    and not (p_section='policies' and key in ('acceptReturns','returnWindowDays'))) then raise invalid_parameter_value; end if;
  for k in select jsonb_object_keys(limits) loop
    v:=p_fields->>k;
    if jsonb_typeof(p_fields->k) is distinct from 'string' or length(v)>(limits->>k)::integer
      or v<>btrim(v) or v ~ '[<>]' or translate(v,chr(10)||chr(13)||chr(9),'') ~ '[[:cntrl:]]' then raise invalid_parameter_value; end if;
    if k like '%Url' and v<>'' then
      domain_pattern := case k when 'twitterUrl' then '(twitter|x)' else lower(replace(k,'Url','')) end;
      if v !~ ('^https://(www[.]|m[.])?' || domain_pattern || '[.]com(/[^[:space:]\\]*)?$') then raise invalid_parameter_value; end if;
    end if;
  end loop;
  if p_section='profile' and ((p_fields->>'phone') !~ '^[+][1-9][0-9]{7,14}$' or p_fields->>'contactName'='') then raise invalid_parameter_value; end if;
  update cp_vendor_account.settings set fields=p_fields, revision=revision+1
    where vendor_id=actor and section=p_section and revision=p_revision returning * into saved;
  if not found then raise serialization_failure; end if;
  return to_jsonb(saved);
end $$;
revoke all on function cp_vendor_account.owner_id() from public,anon,authenticated;
revoke all on function public.cp_vendor_account_section(text),public.cp_vendor_save_account_section(text,integer,jsonb) from public,anon;
grant execute on function public.cp_vendor_account_section(text),public.cp_vendor_save_account_section(text,integer,jsonb) to authenticated;
-- Approved Vendors need the complete active category catalogue even under scoped table RLS.
create function public.cp_vendor_active_categories() returns table(id uuid,name text,slug text,parent_id uuid)
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
begin
  perform cp_vendor_account.owner_id();
  return query select c.id,c.name::text,c.slug::text,c.parent_id from public.categories c
    where c.is_active order by c.name,c.id limit 1000;
end $$;
revoke all on function public.cp_vendor_active_categories() from public,anon;
grant execute on function public.cp_vendor_active_categories() to authenticated;
commit;
-- Recovery: revert the application entry points, revoke the two authenticated EXECUTE
-- grants and retain the private table. Preserve submitted settings for forward repair.