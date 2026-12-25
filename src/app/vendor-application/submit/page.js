'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {createClient} from '@/lib/supabase/client';
import {documentTypes,documentStatus} from '@/lib/vendor-document-input';
import {readSubmission} from '@/lib/vendor-submission';
const button='rounded-lg bg-purple-800 px-4 py-2 text-sm text-white disabled:opacity-50';
export default function SubmissionPage(){
 const [state,setState]=useState(null),[accepted,setAccepted]=useState(false),[busy,setBusy]=useState(true),[message,setMessage]=useState('');
 const db=useRef(null),lock=useRef(true);
 async function run(fn){if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{await fn();}catch(e){setMessage(e instanceof Error?e.message:'Operation not confirmed. Refresh before retrying.');}finally{lock.current=false;setBusy(false);}}
 async function load() {
   setAccepted(false);
   setState(null);
   setState(await readSubmission(db.current));
 }
 useEffect(()=>{
  let active=true;

  async function initialize(){
    try{
      const client=createClient();
      db.current=client;

      const current=await readSubmission(client);

      if(active)setState(current);
    }catch(e){
      if(active){
        setMessage(e instanceof Error
          ? e.message
          : 'Operation not confirmed. Refresh before retrying.');
      }
    }finally{
      if(active){
        lock.current=false;
        setBusy(false);
      }
    }
  }

  initialize();

  return ()=>{active=false;};
 },[]);
 async function submit() {
   if (!accepted || !state?.agreement || state.stage !== 'draft' || state.missing.length || state.blocked) return;
   await run(async () => {
     setAccepted(false);
     setState(null);
     let conflict = false;
     try {
       const {error} = await db.current.rpc('cp_kyc_submit', {
         p_request_id: state.id, p_revision: state.revision,
         p_agreement_id: state.agreement.id, p_hash: state.agreement.hash, p_accept: true
       });
       conflict = error?.code === '40001';
     } catch {
       // A lost response can follow a committed submission. Read status before allowing a retry.
     }
     const current = await readSubmission(db.current);
     if (current.id !== state.id) throw new Error('Application reference could not be confirmed. Refresh status.');
     setState(current);
     if (current.stage === 'submitted') setMessage('Application submitted for security checks and review.');
     else setMessage(conflict ? 'Your application changed. Review the current details before submitting.' :
       'Application is still in draft. Review the agreement and document status before retrying.');
   });
 }
 return <main className="min-h-[70vh] bg-slate-50 px-4 py-8"><div className="max-w-4xl mx-auto space-y-5"><header className="rounded-2xl bg-purple-950 text-white p-6"><h1 className="text-2xl font-bold">Vendor application</h1><p className="text-sm mt-2">Agreement, submission and verification status</p></header><section className="rounded-xl bg-white border p-5 space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><Link href="/vendor-application" className="text-sm underline text-purple-800">Back to business application</Link><button type="button" disabled={busy} onClick={()=>run(load)} className="border rounded-lg px-3 py-2 text-sm">Refresh status</button></div>{message&&<p role="status" className="rounded-lg bg-slate-100 p-3 text-sm">{message}</p>}{!state?<p>{busy?'Loading application…':'Application status not loaded.'}</p>:state.stage==='new'?<p>Complete and save your business application first.</p>:<><h2 className="text-xl font-semibold">{state.stage==='submitted'?'Submitted — awaiting verification':'Review and submit'}</h2><p className="text-xs text-slate-600 break-all">Application reference: {state.id}</p>{state.submittedAt&&<p className="text-sm">Submitted: {new Date(state.submittedAt).toLocaleString()}</p>}{state.acceptedVersion&&<p className="text-sm">Accepted agreement: {state.acceptedVersion}</p>}{state.correctionReason&&<div className="rounded-lg border border-amber-300 p-3"><strong>Correction requested</strong><p className="text-sm whitespace-pre-wrap break-words">{state.correctionReason}</p><Link href="/vendor-application" className="text-purple-800 underline text-sm">Update application</Link></div>}<div className="space-y-2"><h3 className="font-medium">Documents</h3>{state.documents.map(doc=><div key={doc.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-50 p-3 text-sm"><span>{documentTypes[doc.type]}</span><span>{documentStatus(doc)}</span>{doc.reason&&<p className="w-full text-red-700 break-words">{doc.reason}</p>}</div>)}{state.missing.length>0&&<p className="text-sm">Required evidence still needed: {state.missing.map(t=>documentTypes[t]||t).join(', ')}.</p>}{state.blocked>0&&<p className="text-sm">{state.blocked} document(s) currently block submission.</p>}</div>{state.stage==='submitted'?<p className="rounded-lg bg-purple-50 p-3 text-sm">Your submission does not grant vendor access. Security checks and administrator approval must be completed before activation.</p>:<>{state.agreement?<><h3 className="font-semibold">Vendor agreement — {state.agreement.version}</h3><div tabIndex={0} className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border p-4 text-sm">{state.agreement.body}</div><label className="flex gap-3 items-start text-sm"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)} disabled={busy} className="mt-1"/>I have read and accept this version of the vendor agreement.</label><button type="button" className={button} disabled={busy||!accepted||!!state.missing.length||!!state.blocked} onClick={submit}>Submit application</button></>:<p className="rounded-lg bg-slate-50 p-3 text-sm">Your draft remains saved. No vendor agreement was returned for acceptance. Contact support with your application reference.</p>}</>}</>}</section></div></main>;
}
