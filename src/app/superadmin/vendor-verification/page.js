'use client';
import TaxEvidence from '@/components/TaxEvidence';
import {useCallback,useEffect,useRef,useState} from 'react';
import { isUuid } from '@/lib/vendor-catalogue-input';
import Link from 'next/link';
import {createClient} from '@/lib/supabase/client';
import {documentTypes,validDocumentList} from '@/lib/vendor-document-input';

const button='rounded-lg border px-3 py-2 text-sm disabled:opacity-50';
const scanLabel={pending:'Security check pending',clean:'Security check passed',infected:'Security check flagged file',error:'Security check failed'};
import { use as useRoutePromise } from 'react';

export default function VendorVerification({searchParams: queryPromise}){
  const searchParams = useRoutePromise(queryPromise);
 const selected = searchParams?.requestId;
 return <VerificationCentre key={JSON.stringify(selected) ?? 'queue'} selected={selected}/>;
}
function VerificationCentre({selected}){
 const [queue,setQueue]=useState(null),[detail,setDetail]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(true),[cursor,setCursor]=useState(null),[reason,setReason]=useState({}),[correction,setCorrection]=useState('');
 const [readiness,setReadiness]=useState(null),[slug,setSlug]=useState('');
 const lock=useRef(true),db=useRef(null);
 const rpc=useCallback(async (name,args)=>{const {data,error}=await db.current.rpc(name,args);if(error)throw new Error(error.code==='42501'?'Access denied or document security check incomplete. An active superadmin MFA session is required.':error.code==='40001'?'Record changed. Refresh before reviewing.':'Operation not confirmed. Refresh and try again.');return data;},[]);

 const load=useCallback(async (after=null,signal)=>{const data=await rpc('cp_admin_kyc_queue',{p_after:after});if(!Array.isArray(data)||data.length>50)throw new Error('Invalid queue response.');if(signal?.aborted)return;setQueue(data);setCursor(after);},[rpc]);
 const open=useCallback(async id=>{setDetail(null);setReadiness(null);if(!isUuid(id))throw new Error('Invalid application reference.');const data=await rpc('cp_admin_kyc_detail',{p_request_id:id});if(!data||data.id!==id||!validDocumentList(data.documents))throw new Error('Invalid application response.');setDetail(data);setReason({});setCorrection('');setSlug(data.storeName.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,100).replace(/-$/,''));const readiness=await rpc('cp_admin_kyc_activation_readiness',{p_request_id:id});if(!readiness||typeof readiness.ready!=='boolean'||!Array.isArray(readiness.blockers)||readiness.ready!==(readiness.blockers.length===0))throw new Error('Activation readiness not confirmed.');setReadiness(readiness);},[rpc]);
 async function run(fn){if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{await fn();}catch(e){setMessage(e instanceof Error?e.message:'Operation not confirmed.');}finally{lock.current=false;setBusy(false);}}
 useEffect(()=>{
  const controller=new AbortController();
  const {signal}=controller;

  async function initialize(){
   try{
    db.current=createClient();

    await load(null,signal);

    if(!signal.aborted && selected!==undefined){
     await open(selected);
    }
   }catch(e){
    if(!signal.aborted){
     setMessage(
      e instanceof Error
       ? e.message
       : 'Operation not confirmed.'
     );
    }
   }finally{
    if(!signal.aborted){
     lock.current=false;
     setBusy(false);
    }
   }
  }

  initialize();

  return ()=>controller.abort();
 },[load,open,selected]);
 async function download(doc){await run(async()=>{const path=await rpc('cp_admin_kyc_download_path',{p_request_id:detail.id,p_document_id:doc.id});if(typeof path!=='string'||!path.includes(`/${detail.id}/${doc.id}.`))throw new Error('Invalid document reference.');const {data,error}=await db.current.storage.from('vendor-docs').download(path);if(error||!data||data.size!==doc.size)throw new Error('Document download not confirmed.');const url=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));const a=document.createElement('a');a.href=url;a.download=`${doc.type}-${doc.id}.${doc.mime==='application/pdf'?'pdf':doc.mime==='image/jpeg'?'jpg':'png'}`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('Document downloaded. Handle confidential files according to your review policy.');});}
 async function review(doc,decision){const note=decision==='rejected'?(reason[doc.id]||'').trim():null;if(decision==='rejected'&&(!note||note.length>2000)){setMessage('Enter a correction reason of 1–2000 characters.');return;}if(!window.confirm(decision==='verified'?'Confirm that you inspected this document and verified its evidence.':'Confirm that this document requires replacement.'))return;await run(async()=>{const ok=await rpc('cp_admin_kyc_review',{p_request_id:detail.id,p_document_id:doc.id,p_revision:detail.revision,p_decision:decision,p_reason:note});if(ok!==true)throw new Error('Review not confirmed.');await open(detail.id);setMessage(decision==='verified'?'Document verification recorded.':'Correction request recorded.');});}
 async function returnDraft(){const note=correction.trim();if(!note||note.length>2000){setMessage('Enter a correction reason of 1–2000 characters.');return;}if(!window.confirm('Return this application to the applicant for correction?'))return;await run(async()=>{const ok=await rpc('cp_admin_kyc_return_draft',{p_request_id:detail.id,p_revision:detail.revision,p_reason:note});if(ok!==true)throw new Error('Correction request not confirmed.');await open(detail.id);await load(cursor);setMessage('Application returned for correction.');});}
 async function activate(){if(!detail||!readiness?.ready||!slug||slug.length>100||!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))return;if(!window.confirm('Approve this application and activate the vendor account?'))return;await run(async()=>{const result=await rpc('cp_admin_kyc_activate',{p_request_id:detail.id,p_revision:detail.revision,p_store_slug:slug});if(result?.status!=='approved'||result.request_id!==detail.id||!result.vendor_id)throw new Error('Activation not confirmed. Refresh the queue.');setDetail(null);setReadiness(null);await load();setMessage('Vendor activation recorded.');});}
 const blockerLabels={release_locked:'Release authorization pending',not_submitted:'Application not submitted',applicant_ineligible:'Applicant account requires correction',agreement_required:'Current agreement acceptance required',required_documents_missing:'Required documents missing',documents_not_verified:'Document security checks and verification pending'};
 return <main className="max-w-6xl mx-auto p-4 md:p-6 space-y-5"><Link href="/superadmin/catalogue" className="underline text-sm">Back to catalogue</Link><header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Vendor verification centre</h1><p className="text-sm text-slate-600">Application evidence and document review</p></div><Link href="/account/mfa" className={button}>Manage MFA</Link></header>{message&&<p role="status" className="border rounded-lg p-3 text-sm">{message}</p>}
 <section className="rounded-xl border p-4 space-y-3"><div className="flex flex-wrap gap-2 justify-between"><h2 className="font-semibold">Application queue</h2><button className={button} disabled={busy} onClick={()=>run(()=>load(cursor))}>Refresh</button></div>{queue===null?<p>{busy?'Loading applications…':'Application queue not loaded.'}</p>:queue.length===0?<p className="text-sm">No applications on this page.</p>:<div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr className="border-b"><th className="p-2">Store</th><th className="p-2">Stage</th><th className="p-2">Uploaded</th><th className="p-2">Pending scan</th><th className="p-2">Action</th></tr></thead><tbody>{queue.map(r=><tr key={r.id} className="border-b"><td className="p-2"><strong>{r.store_name}</strong><div className="text-xs text-slate-600">{r.legal_business_name}</div></td><td className="p-2">{r.onboarding_stage==='draft'?'Draft — not submitted':r.onboarding_stage}</td><td className="p-2">{r.uploaded_count}</td><td className="p-2">{r.pending_scan_count}</td><td className="p-2"><button className={button} disabled={busy} onClick={()=>run(async()=>{setDetail(null);await open(r.id);})}>Review details</button></td></tr>)}</tbody></table></div>}<div className="flex gap-2">{cursor&&<button className={button} disabled={busy} onClick={()=>run(()=>load())}>First page</button>}{queue?.length===50&&<button className={button} disabled={busy} onClick={()=>run(()=>load(queue[49].id))}>Next page</button>}</div></section>
 {detail&&<section className="rounded-xl border p-4 space-y-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-xl font-semibold">{detail.storeName}</h2><p className="text-sm">{detail.businessName} · {detail.businessType} · {detail.stage==='draft'?'Preliminary draft review':detail.stage}</p><p className="text-xs text-slate-600 break-all">Application {detail.id}</p></div><button className={button} disabled={busy} onClick={()=>run(()=>open(detail.id))}>Refresh application</button></div>{detail.stage==='submitted'&&<div className="rounded-lg border p-4 space-y-2"><h3 className="font-semibold">Application correction</h3><label className="block text-sm">Explain what the applicant needs to correct<textarea maxLength={2000} value={correction} onChange={e=>setCorrection(e.target.value)} className="block w-full rounded border p-2"/></label><button className={button} disabled={busy||!correction.trim()} onClick={returnDraft}>Return for correction</button></div>}{readiness&&<div className="rounded-lg border p-4 space-y-2"><h3 className="font-semibold">Vendor activation</h3>{readiness.ready?<><label className="block text-sm">Store URL slug<input value={slug} maxLength={100} onChange={e=>setSlug(e.target.value)} className="block w-full rounded border p-2"/></label><button className="rounded-lg bg-purple-800 text-white px-3 py-2 text-sm disabled:opacity-50" disabled={busy||!slug||!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)} onClick={activate}>Approve and activate vendor</button></>:<ul className="list-disc pl-5 text-sm">{readiness.blockers.map(code=><li key={code}>{blockerLabels[code]||'Additional verification required'}</li>)}</ul>}</div>}{detail.documents.length===0&&<p>No documents added.</p>}{detail.documents.map(doc=>{const clean=doc.uploaded&&doc.scanStatus==='clean',pending=doc.reviewStatus==='pending';return <article className="rounded-lg border p-4 space-y-3" key={doc.id}><div className="flex flex-wrap justify-between gap-2"><div><h3 className="font-semibold">{documentTypes[doc.type]}</h3><p className="text-xs text-slate-600">{doc.mime} · {Math.ceil(doc.size/1024)} KiB</p></div><div className="text-sm">{doc.uploaded?scanLabel[doc.scanStatus]:'Upload not confirmed'}<div className="font-medium">{doc.reviewStatus==='verified'?'Verified':doc.reviewStatus==='rejected'?'Correction required':'Awaiting review'}</div></div></div>{doc.reason&&<p className="text-sm">Correction reason: {doc.reason}</p>}{clean&&doc.reviewStatus!=='rejected'&&<button className={button} disabled={busy} onClick={()=>download(doc)}>Download for inspection</button>}{clean&&pending&&<div className="space-y-2"><label className="block text-sm">Correction reason<textarea className="block w-full rounded border p-2" maxLength={2000} value={reason[doc.id]||''} onChange={e=>setReason(old=>({...old,[doc.id]:e.target.value}))}/></label><div className="flex flex-wrap gap-2"><button className="rounded-lg bg-purple-800 text-white px-3 py-2 text-sm disabled:opacity-50" disabled={busy} onClick={()=>review(doc,'verified')}>Verify document</button><button className={button} disabled={busy} onClick={()=>review(doc,'rejected')}>Request correction</button></div></div>}</article>;})}</section>}
 <TaxEvidence admin/></main>;
}
