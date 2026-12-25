'use client';
import {useState,useEffect,useRef} from 'react';
import {FileCheck,RefreshCw,UploadCloud} from 'lucide-react';
import {createClient} from '@/lib/supabase/client';
import {documentOptions,validateDocument,validReservation,validDocumentList,documentStatus} from '@/lib/vendor-document-input';

export default function VendorDocumentPanel(props){
 const key=JSON.stringify([props.requestId,!!props.dirty]);
 return <DocumentContent key={key} {...props}/>;
}

function DocumentContent({requestId,draft,dirty,onSave,busy:parentBusy,onBusy}){
 const [rows,setRows]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 const db=useRef(null);
 useEffect(()=>{let live=true;if(!requestId||dirty)return;db.current=createClient();db.current.rpc('list_vendor_documents',{p_request_id:requestId}).then(({data,error})=>{if(live){if(error||!validDocumentList(data))setMessage('Could not load document status. Refresh to try again.');else setRows(data);}}).catch(()=>{if(live)setMessage('Could not load document status.');});return()=>{live=false;};},[requestId,dirty]);
 async function load(){const {data,error}=await db.current.rpc('list_vendor_documents',{p_request_id:requestId});if(error||!validDocumentList(data))throw new Error('Document status could not be confirmed.');setRows(data);return data;}
 async function refresh(){if(lock.current||parentBusy)return;lock.current=true;setBusy(true);onBusy(true);setMessage('');try{await load();}catch{setMessage('Could not load document status. Try again.');}finally{lock.current=false;setBusy(false);onBusy(false);}}
 async function upload(type,file){
  if(lock.current||parentBusy||dirty||!requestId||!rows)return;
  const validation=validateDocument(file);if(validation){setMessage(validation);return;}
  lock.current=true;setBusy(true);onBusy(true);setMessage('');
  try{
   const {data:userData,error:userError}=await db.current.auth.getUser();if(userError||!userData?.user?.id)throw new Error('Sign in again before uploading.');
   const bytes=await file.arrayBuffer();const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
   const {data:slot,error}=await db.current.rpc('reserve_vendor_document',{p_request_id:requestId,p_type:type,p_mime:file.type,p_size:file.size,p_sha:hash});
   if(error||!validReservation(slot,userData.user.id,requestId,file.type))throw new Error(error?.code==='54000'?'Document replacement limit reached. Contact support.':'Could not reserve the upload. Reload before trying again.');
   if(!slot.uploaded){
    const {error:uploadError}=await db.current.storage.from('vendor-docs').upload(slot.path,file,{contentType:file.type,upsert:false,cacheControl:'0'});
    if(uploadError){const current=await load();if(!current.some(d=>d.id===slot.id&&d.uploaded))throw new Error('Upload not confirmed. Select the same file to retry.');}
   }
   const current=await load();const doc=current.find(d=>d.id===slot.id&&d.type===type&&d.uploaded);
   if(!doc)throw new Error('Upload not confirmed. Refresh before retrying.');
   setMessage(`Document received. ${documentStatus(doc)}.`);
  }catch(e){setMessage(e instanceof Error&&['Sign in again before uploading.','Document replacement limit reached. Contact support.','Could not reserve the upload. Reload before trying again.','Upload not confirmed. Select the same file to retry.','Upload not confirmed. Refresh before retrying.','Document status could not be confirmed.'].includes(e.message)?e.message:'Upload not confirmed. Refresh before retrying.');}
  finally{lock.current=false;setBusy(false);onBusy(false);}
 }
 if(!requestId||dirty)return <div className="rounded-xl border bg-slate-50 p-4 space-y-3"><p className="text-sm">Save your business and contact details before adding verification documents.</p><button type="button" onClick={onSave} disabled={parentBusy} className="rounded-lg bg-purple-800 text-white px-4 py-2 text-sm">Save business details</button></div>;
 return <div className="space-y-4"><div className="flex flex-wrap justify-between items-center gap-2"><p className="text-sm text-slate-600">PDF, JPEG or PNG · Up to 5 MiB each. Documents are stored privately and checked before review.</p><button type="button" onClick={refresh} disabled={busy||parentBusy} className="flex items-center gap-2 border rounded-lg px-3 py-2 text-sm disabled:opacity-50"><RefreshCw size={15}/> Refresh status</button></div><p className="text-sm text-slate-600">Use synthetic documents in the test environment. The evidence checklist is a proposed policy, not a legal determination.</p>
 {!rows&&!message?<p role="status">Loading documents…</p>:null}
 {rows&&documentOptions(draft).map(({type,label,required})=>{const doc=rows.find(d=>d.type===type);return <div key={type} className="rounded-xl border p-4 space-y-3"><div className="flex items-center gap-3"><FileCheck className="text-purple-700" size={20}/><div className="flex-1"><h3 className="text-sm font-semibold">{label}</h3><p className="text-xs text-slate-500">{required?'Checklist evidence':'Additional evidence'} · {documentStatus(doc)}</p></div></div>{doc?.reviewStatus==='rejected'&&doc.reason&&<p className="text-sm text-red-700">Correction reason: {doc.reason}</p>}<label className="block border border-dashed rounded-lg p-3 text-sm text-purple-800"><span className="flex gap-2 items-center mb-2"><UploadCloud size={16}/>{doc?'Choose replacement':'Choose document'}</span><input aria-label={label} type="file" accept="application/pdf,image/jpeg,image/png" disabled={busy||parentBusy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)upload(type,file);}} className="block w-full text-sm file:rounded file:border-0 file:bg-purple-50 file:px-3 file:py-2 file:text-purple-800 disabled:opacity-50"/></label></div>;})}
 {message&&<p role="status" className="bg-slate-100 rounded-lg p-3 text-sm">{message}</p>}</div>;
}
