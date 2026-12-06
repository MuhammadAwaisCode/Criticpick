'use client';
import { useRef,useState } from 'react';
import { requestCustomerCancellation } from '@/actions/customerActions';
export default function CancellationForm({orderId}) {
 const [reason,setReason]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState(false);
 const lock=useRef(false);
 async function submit(e){e.preventDefault();if(lock.current||confirmed)return;lock.current=true;setBusy(true);setNotice('');try{const r=await requestCustomerCancellation(orderId,reason);setConfirmed(r.success===true);setNotice(r.success?'Cancellation request recorded. Your order is not cancelled until reviewed.':r.error||'Request not confirmed.');}catch{setNotice('Request not confirmed. Refresh before retrying.');}finally{lock.current=false;setBusy(false);}}
 return <details className="mt-4 border-t pt-3"><summary className="text-sm text-purple-700 font-semibold cursor-pointer">Request cancellation</summary><form onSubmit={submit} className="space-y-2 mt-2"><label className="block text-xs">Reason<textarea className="block w-full rounded border p-2 text-sm" required minLength={10} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy||confirmed}/></label><button className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50" disabled={busy||confirmed}>Submit cancellation request</button></form>{notice&&<p role="status" className="text-xs mt-2">{notice}</p>}</details>;
}
