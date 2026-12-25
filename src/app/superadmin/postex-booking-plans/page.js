import Link from 'next/link';
import {createClient} from '@/lib/supabase/server';
import {isUuid,parsePlanPage,canPrepare} from '@/lib/postex-booking-plans.mjs';
import {prepareBookingPlan} from './actions';
import {readDispatchPreview} from '@/lib/postex-dispatch-preview.mjs';
export const dynamic='force-dynamic';
export default async function Page({searchParams: queryPromise}) {
  const searchParams = await queryPromise;
  let result=null, split=null;
  try {
    const after=searchParams?.after;
    if(after===undefined||isUuid(after)) {
      const db=await createClient();
      const {data,error}=await db.rpc('cp_admin_postex_booking_plans',{p_after:after??null});
      if(!error) result=parsePlanPage(data);
      if(result&&isUuid(searchParams?.split)&&result.rows.some(row=>row.id===searchParams.split)) split=await readDispatchPreview(db,searchParams.split);
    }
  } catch { /* fail closed */ }
  return <main className="max-w-6xl mx-auto p-4 space-y-5">
    <Link href="/superadmin/postex-readiness" className="text-sm underline">Back to PostEx readiness</Link>
    <h1 className="text-2xl font-semibold">Dispatch booking proposals</h1>
    <p className="text-sm">Internal proposals only. A reference is not a PostEx tracking number. Booking is locked; verified parcel measurements, pickup routing and COD allocation are required before release.</p>
    {!result?<p role="alert">Unable to verify proposals. Check superadmin access and MFA.</p>:<>
      {searchParams?.error==='1'&&<p role="alert">Proposal could not be saved. Review current request eligibility.</p>}
      {split&&<section className="border rounded-lg p-4 space-y-3">
        <h2 className="font-semibold">Order dispatch grouping</h2>
        {split.state==='blocked'?<p role="status" className="text-sm">{({UNAVAILABLE:'Preview unavailable. Check database integration and admin MFA.',ORDER_NOT_ELIGIBLE:'Order, pickup policy or existing booking prevents a fresh preview.',TOTAL_MISMATCH:'Order totals or request identity do not reconcile.',INCOMPLETE_ORDER:'Complete order item evidence is required.',INVALID_ITEM:'Order items must be eligible and unallocated.',DISPATCH_NOT_READY:'Every item needs a matching active dispatch request, vendor warehouse and registered local mapping.'})[split.reason]??'Preview could not be verified.'}</p>:<>
          <p className="text-sm">{split.groups.length} candidate shipment group(s) · Order total: PKR {split.total}</p>
          {split.allocationStatus==='allocation_required'&&<p role="status" className="text-sm">Shipping, tax or discount requires an approved per-shipment allocation. No COD amounts assigned.</p>}
          {split.groups.map(group=><div key={group.vendorId+group.warehouseId} className="border rounded p-3 text-sm space-y-1">
            <p className="break-all">Vendor: {group.vendorId}</p><p className="break-all">Warehouse: {group.warehouseId}</p>
            <p>{group.items.length} order line(s) · {group.items.reduce((sum,item)=>sum+item.quantity,0)} sale units</p>
            <p>Merchandise subtotal: PKR {group.subtotal} · COD preview: {group.codCandidate===null?'Not allocated':'PKR '+group.codCandidate}</p>
          </div>)}
        </>}
        <p className="text-sm">Read-only preview. Local mapping is not carrier confirmation. Physical parcel measurements and atomic booking release remain required.</p>
      </section>}
      {result.rows.length===0?<p>No dispatch requests or saved proposals on this page.</p>:<div className="space-y-3">{result.rows.map(row=><article key={row.id} className="border rounded-lg p-4 space-y-2">
        <h2 className="font-semibold">{row.order_number} · {row.product_name}</h2>
        <p className="text-sm">Quantity: {row.quantity} · Request: {row.request_status}</p>
        <Link href={'/superadmin/postex-booking-plans?split='+row.id+(isUuid(searchParams?.after)?'&after='+searchParams.after:'')} className="text-sm underline">Review order shipment groups</Link>
        <p className="text-sm">Local warehouse mapping: {row.local_mapping_ready?'Registered locally (live confirmation required)':'Not ready'}</p>
        {row.internal_reference?<><p className="text-sm break-all">Internal reference: {row.internal_reference}</p><p className="text-sm">{row.eligible?'Proposal saved; revalidation required before any execution.':'Historical proposal; request no longer eligible.'}</p><Link href={'/superadmin/postex-execution?request='+row.id} className="text-sm underline">Review execution and recovery</Link></>:row.other_plan?<p className="text-sm">An internal proposal already exists for this order.</p>:canPrepare(row)?<form action={prepareBookingPlan}><input type="hidden" name="request" value={row.id}/><button type="submit" className="rounded bg-gray-900 text-white px-4 py-2">Save internal proposal</button></form>:<p className="text-sm">Request does not meet the current single-item COD proposal criteria. Multi-vendor dispatch requires a verified per-shipment COD allocation.</p>}
      </article>)}</div>}
      <nav className="flex gap-4 text-sm">{searchParams?.after&&<Link href="/superadmin/postex-booking-plans" className="underline">First page</Link>}{result.next&&<Link href={'/superadmin/postex-booking-plans?after='+result.next} className="underline">Next page</Link>}</nav>
    </>}
  </main>;
}
