import 'server-only';
import PostexParcelPreparation from './ParcelPreparation';
import Link from 'next/link';
import {createClient} from '@/lib/supabase/server';
import {isUuid} from '@/lib/postex-booking-plans.mjs';
import {readPostexShipment} from '@/lib/postex-shipment-read.mjs';
import {validSnapshot,readRecovery} from '@/lib/postex-execution-read.mjs';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const messages={MATCH_NOT_CONFIRMED:'No unique match found in the last two Pakistan calendar dates. This does not establish that a booking never occurred.',DUPLICATE_REFERENCE:'Duplicate carrier references require investigation.',DUPLICATE_TRACKING:'Duplicate carrier tracking identifiers require investigation.',LIST_INVALID:'The carrier list could not be validated.',TRACKING_MISMATCH:'Independent tracking lookup did not match the expected reference and COD amount.',CARRIER_RESPONSE_UNVERIFIED:'Carrier response could not be verified.',TOKEN_MISSING:'PostEx server configuration is incomplete.',SNAPSHOT_INVALID:'Proposal snapshot could not be verified.',IDENTITY_MATCHED:'Carrier reference, tracking identifier and COD amount matched. No shipment or payment state was changed.'};
export default async function Page({searchParams: queryPromise}) {
  const searchParams = await queryPromise;
 const id=searchParams?.request;
 let snapshot=null;
 if(isUuid(id))try{const db=await createClient();const {data,error}=await db.rpc('cp_admin_postex_execution_snapshot',{p_request:id});if(!error&&validSnapshot(data,id))snapshot=data;}catch{/* fail closed */}
 let recovery=null;
 if(snapshot&&searchParams?.check==='1')recovery=await readRecovery(snapshot,id,process.env.POSTEX_API_TOKEN);
 const enabled=process.env.POSTEX_SHIPMENT_READ_ENABLED==='true';
 const operation=searchParams?.observe;
 const matched=snapshot?.attempt_state==='identity_matched';
 let observation=null;
 if(enabled&&matched&&['tracking','cod'].includes(operation))try{observation=await readPostexShipment(await createClient(),id,operation,{enabled,token:process.env.POSTEX_API_TOKEN,fetchImpl:fetch});}catch{observation={state:'unavailable'};}
 return <main className="max-w-5xl mx-auto p-4 space-y-5">
  <Link href="/superadmin/postex-booking-plans" className="text-sm underline">Back to dispatch proposals</Link>
  <h1 className="text-2xl font-semibold">Booking execution review</h1>
  {!snapshot?<p role="alert">Proposal unavailable or access could not be verified. Superadmin MFA and a saved proposal are required.</p>:<>
   <section className="border rounded-lg p-4 space-y-2">
    <p className="break-all">Internal reference: {snapshot.reference}</p>
    <p>Draft pickup mode: {snapshot.draft_mode}</p>
    <p>Order eligibility: {snapshot.eligible?'Meets proposal criteria':'Not eligible'}</p>
    <p>Local vendor warehouse mapping: {snapshot.local_mapping_ready?'Registered locally':'Not ready'}</p>
    <p>Attempt journal: {snapshot.attempt_state==='no_attempt'?'No attempt recorded':snapshot.attempt_state.replaceAll('_',' ')}</p>
    <p>Booking release: locked.</p>
   </section>
   <PostexParcelPreparation requestId={id} failed={searchParams?.parcel_error==='1'}/>
   <form method="get" className="space-y-2"><input type="hidden" name="request" value={id}/><button name="check" value="1" className="rounded bg-gray-900 text-white px-4 py-2">Check existing carrier reference</button><p className="text-sm">Read-only lookup. No new parcel is created. A missing match never permits a retry.</p></form>
   {recovery&&<p role="status" className="border rounded p-4">{messages[recovery.reason]??'Carrier response could not be verified.'}</p>}
   <section className="border rounded-lg p-4 space-y-3">
    <h2 className="font-semibold">Verified shipment observations</h2>
    {!enabled?<p className="text-sm">Carrier shipment reads are not enabled.</p>:!matched?<p className="text-sm">A persisted identity-matched shipment is required.</p>:<>
     <form method="get" className="flex flex-wrap gap-2"><input type="hidden" name="request" value={id}/><button name="observe" value="tracking" className="border rounded px-3 py-2">Read tracking</button><button name="observe" value="cod" className="border rounded px-3 py-2">Read COD settlement</button></form>
     <a className="text-sm underline" href={'/api/admin/postex-airway-bill/'+id}>Retrieve private airway bill</a>
     {observation?.state==='unavailable'&&<p role="alert">Verified shipment or carrier response unavailable.</p>}
     {observation?.state==='ok'&&operation==='tracking'&&<div role="status" className="text-sm space-y-1"><p>Recorded shipment: {observation.result.currentStatus}</p><p>Carrier observation: {observation.result.carrierStatus??'Unknown status'}</p><p>Assessment: {observation.result.disposition}</p><p>Observed at: {observation.result.observedAt}</p></div>}
     {observation?.state==='ok'&&operation==='cod'&&<div role="status" className="text-sm space-y-1"><p>Carrier reports settlement: {observation.result.carrierReportsSettled?'Yes':'No'}</p><p>Bank receipt: not verified by this lookup.</p><p>Observed at: {observation.result.observedAt}</p></div>}
    </>}
    <p className="text-sm">Read-only carrier evidence. No delivery, payment, refund or payout is recorded by these operations.</p>
   </section>
  </>}
 </main>;
}
