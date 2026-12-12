-- One-time manual operation after proposal.sql. A repeated run preserves
-- the existing row, including any lease, fingerprint or terminal outcome.
begin;
set local role postgres;
do $$
declare
  target uuid;
begin
  select v.id into strict target
    from public.vendor_requests r join public.vendors v
      on v.id = r.user_id and v.user_id = r.user_id
    where r.id = '961cd13e-66f1-4784-93d8-ddb065fe1b2a'::uuid
      and r.status = 'approved' and v.is_approved and v.account_status = 'active'
      and v.verification_status = 'verified' and v.store_name = 'Awais co'
      and v.store_slug = 'awais-co'
      and exists (select 1 from public.vendor_verification_events e
        where e.request_id = r.id and e.event_type = 'vendor_activated'
          and e.actor_id = r.reviewed_by)
    for share of r,v;
  insert into public.vendor_approval_email(vendor_id) values (target)
    on conflict (vendor_id) do nothing;
end $$;
commit;
