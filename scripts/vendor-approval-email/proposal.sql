-- Initial migration for manual review. The activation RPC appends its event
-- after the vendor and request writes, in the same transaction.
begin;

-- Create the table and all SECURITY DEFINER functions under the reviewed owner.
set local role postgres;
set local search_path = pg_catalog, pg_temp;

create table public.vendor_approval_email (
  vendor_id uuid primary key,
  state text not null default 'pending' check (state in ('pending','accepted','review')),
  due_at timestamptz not null default now(),
  first_attempt timestamptz,
  attempts integer not null default 0,
  lease uuid,
  payload_sha256 text check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  provider_id uuid,
  last_result text
);
alter table public.vendor_approval_email enable row level security;
revoke all on public.vendor_approval_email from public, anon, authenticated, service_role;
create index vendor_approval_email_due on public.vendor_approval_email(due_at) where state = 'pending';

create function public.enqueue_vendor_approval_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_relid <> 'public.vendor_verification_events'::regclass or tg_op <> 'INSERT'
     or tg_when <> 'AFTER' or tg_level <> 'ROW' or new.event_type <> 'vendor_activated' then
    raise exception 'Unexpected activation event trigger context';
  end if;
  insert into public.vendor_approval_email(vendor_id)
    select v.id from public.vendor_requests r join public.vendors v
      on v.id = r.user_id and v.user_id = r.user_id
    where r.id = new.request_id and r.status = 'approved' and r.reviewed_by = new.actor_id
      and v.is_approved and v.account_status = 'active' and v.verification_status = 'verified'
    on conflict (vendor_id) do nothing;
  return null;
end $$;
revoke all on function public.enqueue_vendor_approval_email()
  from public, anon, authenticated, service_role, criticpick_vendor_executor;
-- AFTER ROW WHEN is evaluated at insertion, before entering the trigger's
-- definer context. Trigger-function EXECUTE is checked at CREATE TRIGGER.
create trigger enqueue_vendor_approval_email after insert
on public.vendor_verification_events for each row
when (current_user = 'criticpick_vendor_executor' and new.event_type = 'vendor_activated')
execute function public.enqueue_vendor_approval_email();

create function public.claim_vendor_approval_email() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  job public.vendor_approval_email;
  recipient text;
  store text;
begin
  select * into job from public.vendor_approval_email
    where state = 'pending' and due_at <= now()
    order by due_at, vendor_id limit 1 for update skip locked;
  if not found then return null; end if;

  select u.email, v.store_name into recipient, store
    from public.vendors v join auth.users u on u.id = v.user_id
    where v.id = job.vendor_id and v.is_approved and v.account_status = 'active'
      and v.verification_status = 'verified' and u.email_confirmed_at is not null;
  if nullif(trim(recipient),'') is null or nullif(trim(store),'') is null
     or job.first_attempt <= now() - interval '23 hours' then
    update public.vendor_approval_email set state = 'review', lease = null,
      last_result = 'eligibility_or_retry_window' where vendor_id = job.vendor_id;
    return jsonb_build_object('state','review');
  end if;

  update public.vendor_approval_email set lease = gen_random_uuid(),
    first_attempt = coalesce(first_attempt, now()), attempts = attempts + 1,
    due_at = now() + interval '2 minutes'
    where vendor_id = job.vendor_id returning * into job;
  return jsonb_build_object('vendor',job.vendor_id,'lease',job.lease,
    'expires',least(job.due_at,job.first_attempt + interval '23 hours'),'email',recipient,'store',store);
end $$;

create function public.authorize_vendor_approval_email(p_vendor uuid, p_lease uuid,
  p_sha256 text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  job public.vendor_approval_email;
  checked_at timestamptz;
begin
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid email fingerprint';
  end if;
  select * into job from public.vendor_approval_email
    where vendor_id = p_vendor and state = 'pending' and lease = p_lease for update;
  checked_at := clock_timestamp();
  if not found or job.due_at <= checked_at + interval '10 seconds' then return 'denied'; end if;
  if job.first_attempt + interval '23 hours' <= checked_at + interval '10 seconds' or
     (job.payload_sha256 is not null and job.payload_sha256 <> p_sha256) then
    update public.vendor_approval_email set state = 'review', lease = null,
      last_result = case when job.payload_sha256 <> p_sha256 then 'payload_changed'
                         else 'retry_window' end where vendor_id = p_vendor;
    return 'review';
  end if;
  if job.payload_sha256 is null then
    update public.vendor_approval_email set payload_sha256 = p_sha256 where vendor_id = p_vendor;
  end if;
  return 'authorized';
end $$;

create function public.finish_vendor_approval_email(p_vendor uuid, p_lease uuid,
  p_result text, p_provider uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_result is null or p_result not in ('accepted','retry','review')
    or ((p_result = 'accepted') <> (p_provider is not null)) then
    raise exception 'Invalid email outcome';
  end if;
  update public.vendor_approval_email set
    state = case when p_result = 'retry' then 'pending' else p_result end,
    due_at = now() + make_interval(mins => least(60, 1 << least(attempts,6))),
    lease = null, provider_id = p_provider, last_result = p_result
    where vendor_id = p_vendor and state = 'pending' and lease = p_lease;
  return found;
end $$;
revoke all on function public.claim_vendor_approval_email(),
  public.authorize_vendor_approval_email(uuid,uuid,text),
  public.finish_vendor_approval_email(uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.claim_vendor_approval_email(),
  public.authorize_vendor_approval_email(uuid,uuid,text),
  public.finish_vendor_approval_email(uuid,uuid,text,uuid) to service_role;
-- Abort on unexpected inherited/effective grants as well as unexpected defaults.
do $$
declare
  actor text;
  fn regprocedure;
begin
  if not exists (select 1 from pg_proc where oid =
      'public.cp_admin_kyc_activate(uuid,integer,text)'::regprocedure
      and prosecdef and proowner = 'criticpick_vendor_executor'::regrole
      and 'search_path=pg_catalog, pg_temp' = any(proconfig)) then
    raise exception 'Unexpected activation RPC security configuration';
  end if;
  if exists (select 1 from unnest(array['request_id','actor_id','event_type']) as cols(col)
    where not has_column_privilege('criticpick_vendor_executor',
      'public.vendor_verification_events',col,'INSERT')) then
    raise exception 'Activation executor cannot insert the expected event';
  end if;
  -- Flag competing routines naming the activation event. Source inspection
  -- cannot prove absence of dynamic SQL or indirect writers; review those
  -- paths in the deployed executor-owned functions before applying.
  select p.oid::regprocedure into fn from pg_proc p
    where p.proowner = 'criticpick_vendor_executor'::regrole
      and p.oid <> 'public.cp_admin_kyc_activate(uuid,integer,text)'::regprocedure
      and p.prosrc ilike '%vendor_activated%'
      and p.prokind in ('f','p')
    limit 1;
  if found then
    raise exception 'Review additional executor routine referencing vendor_activated: %', fn;
  end if;
  foreach actor in array array['anon','authenticated','service_role','criticpick_vendor_executor'] loop
    if actor <> 'criticpick_vendor_executor' and pg_has_role(actor,'criticpick_vendor_executor','MEMBER') then
      raise exception 'Unexpected activation executor membership for %', actor;
    end if;
    if has_table_privilege(actor,'public.vendor_approval_email','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege(actor,'public.vendor_approval_email','SELECT,INSERT,UPDATE,REFERENCES')
       or has_function_privilege(actor,'public.enqueue_vendor_approval_email()','EXECUTE') then
      raise exception 'Unexpected direct outbox access for %', actor;
    end if;
    foreach fn in array array['public.claim_vendor_approval_email()'::regprocedure,
      'public.authorize_vendor_approval_email(uuid,uuid,text)'::regprocedure,
      'public.finish_vendor_approval_email(uuid,uuid,text,uuid)'::regprocedure] loop
      if has_function_privilege(actor,fn,'EXECUTE') <> (actor = 'service_role') then
        raise exception 'Unexpected worker RPC access for %', actor;
      end if;
    end loop;
  end loop;
end $$;
commit;
