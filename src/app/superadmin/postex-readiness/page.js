import Link from 'next/link';
import {createClient} from '@/lib/supabase/server';
import {loadPostexReadiness} from '@/lib/postex-server';
import {isPickupDraft} from '@/lib/postex-pickup-draft.mjs';
import {savePickupDraft} from './pickup-actions';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export default async function Page({searchParams: queryPromise}) {
  const searchParams = await queryPromise;
  const db=await createClient();
  const result=await loadPostexReadiness(db,searchParams?.check==='1');
  if(result.state==='denied') return <main className="max-w-5xl mx-auto p-6"><h1 className="text-xl font-semibold">PostEx readiness</h1><p role="alert" className="mt-4">Access could not be verified. Sign in with an authorized superadmin account and complete MFA.</p></main>;
  let draft=null;
  try {
    const {data,error}=await db.rpc('cp_admin_postex_pickup_draft');
    if(!error&&isPickupDraft(data)) draft=data;
  } catch { /* no form until the draft can be verified */ }
  const local=result.local;
  const remote=result.remote;
  const metrics=local?[['PostEx provider records',local.provider_records],['Active COD providers',local.active_cod_providers],['Active PK warehouses',local.active_warehouses],['Registered active mappings',local.registered_mappings],...(remote?[['Registered PostEx addresses',remote.registeredAddresses],['Matching mapped addresses',local.matched_codes],['Unmapped PostEx addresses',local.unmapped_codes],['Matching ready warehouses',local.ready_warehouses],['Distinct cities',remote.distinctCities],['Pickup cities',remote.pickupCities],['Delivery cities',remote.deliveryCities]]:[])]:[];
  return <main className="max-w-6xl mx-auto p-4 space-y-5">
    <Link href="/superadmin/logistics" className="text-sm underline">Back to logistics</Link>
    <div><Link href="/superadmin/postex-booking-plans" className="text-sm underline">Dispatch booking proposals</Link></div>
    <div><h1 className="text-2xl font-semibold">PostEx readiness</h1><p className="text-sm mt-2">Read-only account and warehouse mapping verification. No parcels or payments are created.</p></div>
    {draft&&<section className="border rounded-lg p-4 space-y-3">
      <h2 className="font-semibold">Pickup routing proposal</h2>
      <p className="text-sm">Save a draft preference for CEO review. It does not change courier mappings or enable shipments.</p>
      <p className="text-sm">Saved mode: <strong>{{undecided:'Not decided',central:'Central pickup hub',vendor:'Vendor pickup locations'}[draft.draft_mode]}</strong> · Revision {draft.revision}</p>
      <form action={savePickupDraft} className="flex flex-wrap gap-3 items-end">
        <input type="hidden" name="revision" value={draft.revision}/>
        <label className="text-sm">Pickup mode<select name="mode" defaultValue={draft.draft_mode} className="block mt-1 border rounded p-2 bg-white text-gray-900"><option value="undecided">Not decided</option><option value="central">Central pickup hub</option><option value="vendor">Vendor pickup locations</option></select></label>
        <button type="submit" className="rounded-lg bg-gray-900 text-white px-4 py-2">Save draft</button>
      </form>
      {searchParams?.draft_error==='1'&&<p role="alert" className="text-sm">Draft could not be saved. Reload and confirm your permissions before retrying.</p>}
      <p className="text-sm">Booking release: locked.</p>
    </section>}
    {!draft&&<p role="alert" className="text-sm">Pickup proposal could not be verified.</p>}
    <form method="get"><button name="check" value="1" className="rounded-lg bg-gray-900 text-white px-4 py-2">Check live PostEx metadata</button></form>
    {result.state==='api_error'&&<p role="alert">PostEx metadata could not be verified. Database counts below are local only.</p>}
    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">{metrics.map(([name,value])=><div key={name} className="border rounded-lg p-4"><p className="text-sm">{name}</p><p className="text-xl font-semibold mt-1">{Number.isSafeInteger(value)&&value>=0?value:'Not verified'}</p></div>)}</div>
    {remote&&<><section className="border rounded-lg p-4"><h2 className="font-semibold">Supported order types</h2><p className="mt-2 text-sm">{remote.orderTypes.join(', ')}</p></section><section className="border rounded-lg p-4"><h2 className="font-semibold">Carrier status vocabulary</h2><p className="text-sm mt-2">Labels only — not evidence of any delivery.</p><ul className="grid md:grid-cols-2 gap-2 mt-3 text-sm">{remote.shipmentStatuses.map(status=><li key={status}>{status}</li>)}</ul></section></>}
  </main>;
}
