'use client';
import {useEffect,useRef,useState} from 'react';
import {createClient} from '@/lib/supabase/client';
import {publicId} from '@/lib/regional-catalogue.mjs';

const extensions={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'};
function valid(r){
 return r&&publicId(r.id)&&publicId(r.vendor_id)&&Number.isSafeInteger(r.revision)&&r.revision>0&&
  /^[A-Z]{2}$/.test(r.jurisdiction)&&typeof r.registration_number==='string'&&['reserved','submitted','verified','rejected'].includes(r.state)&&
  Object.hasOwn(extensions,r.mime)&&Number.isInteger(r.bytes)&&r.bytes>0&&r.bytes<=3145728&&
  /^[a-f0-9]{64}$/.test(r.sha256)&&r.path===r.vendor_id+'/'+r.id+'/'+r.sha256;
}
const button='border rounded px-3 py-2 text-sm disabled:opacity-50';
export default function TaxEvidence(props){
 return <Panel {...props} key={JSON.stringify([props.admin,props.owner,props.country])}/>;
}
function Panel({owner=null,country=null,revision=null,admin=false}){
 const [db]=useState(createClient),[rows,setRows]=useState(null),[reload,setReload]=useState(0),[offset,setOffset]=useState(0);
 const [error,setError]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[opened,setOpened]=useState(null);
 const file=useRef(null),lock=useRef(false);
 function resetPage(){
  setRows(null);
  setError('');
  setOpened(null);
 }

 function refreshPage(){
  resetPage();
  setReload(v=>v+1);
 }

 useEffect(()=>{
  let current=true;
  async function load(){
   try{
    const {data,error}=await db.rpc('cp_tax_cases_v1',{p_admin:admin,p_offset:offset});
    if(error||!Array.isArray(data)||data.length>50||data.some(r=>!valid(r)||(admin?r.state!=='submitted':r.vendor_id!==owner)))throw Error();
    if(current)setRows(data);
   }catch{if(current)setError('Tax submissions could not be loaded.');}
  }
  load();return ()=>{current=false;};
 },[db,admin,offset,reload,owner]);
 async function run(task){
  if(lock.current)return;lock.current=true;setBusy(true);setError('');setStatus('');
  try{await task();}catch(e){setError(e.message||'Operation could not be confirmed.');}finally{lock.current=false;setBusy(false);}
 }
 async function upload(){
  const doc=file.current?.files[0];
  if(!doc||!Object.hasOwn(extensions,doc.type)||doc.size<1||doc.size>3145728)throw Error('Choose a PDF, JPEG or PNG of at most 3 MiB.');
  const response=await fetch('/api/vendor/tax-evidence?country='+country+'&revision='+revision,{method:'POST',headers:{'Content-Type':doc.type},body:doc,cache:'no-store'});
  const receipt=await response.json();
  if(!response.ok)throw Error(receipt.error||'Submission failed.');
  if(!publicId(receipt.id)||receipt.vendor_id!==owner||receipt.jurisdiction!==country||receipt.revision!==revision||receipt.state!=='submitted')throw Error('Submission receipt did not match.');
  file.current.value='';setStatus('Evidence submitted for administrator review.');setOffset(0);refreshPage();
 }
 async function download(row){
  setOpened(null);
  const {data,error}=await db.storage.from('vendor-tax-evidence').download(row.path);
  if(error||data?.size!==row.bytes)throw Error('Evidence download failed.');
  const bytes=await data.arrayBuffer();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(hash!==row.sha256)throw Error('Evidence digest mismatch.');
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
  const a=document.createElement('a');a.href=url;a.download='tax-'+row.jurisdiction+'-'+row.id+'.'+extensions[row.mime];a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);setOpened(row.id);setStatus('Evidence downloaded. Inspect the document against the registration before deciding.');
 }
 async function decide(row,state,reason){
  const {data,error}=await db.rpc('cp_tax_decide_v1',{p_id:row.id,p_sha:row.sha256,p_decision:state,p_reason:reason});
  if(error||data?.id!==row.id||data.state!==state||data.sha256!==row.sha256||data.vendor_id!==row.vendor_id||data.revision!==row.revision||
   (state==='rejected'&&data.reason!==reason))throw Error('Decision was not confirmed. Refresh submissions.');
  setStatus('Review recorded as '+state+'.');refreshPage();
 }
 return <section className="space-y-3 border-t pt-3"><h3 className="font-bold">{admin?'Tax evidence awaiting review':'Tax evidence and decisions'}</h3>
 {!admin&&revision>0&&<div className="space-y-2"><label>Evidence for saved {country} revision {revision}<input ref={file} type="file" accept="application/pdf,image/jpeg,image/png" className="block" disabled={busy}/></label>
 <button type="button" className={button} disabled={busy||!rows} onClick={()=>run(upload)}>Submit document for verification</button></div>}
 {error&&<p role="alert">{error}</p>}{status&&<p role="status">{status}</p>}
 {!rows&&!error&&<p>Loading submissions…</p>}{rows?.length===0&&<p>No submissions on this page.</p>}
 {rows?.map(r=><article className="border-t pt-2" key={r.id}><p>{r.jurisdiction} · {r.registration_number} · Revision {r.revision} · {r.state==='reserved'?'Upload pending':r.state}</p>
 {r.reason&&<p>{r.reason}</p>}
 {admin&&<><p>Vendor {r.vendor_id}</p><button disabled={busy} className={button} onClick={()=>run(()=>download(r))}>Download evidence</button>
 <button disabled={busy||opened!==r.id} className={button} onClick={()=>run(()=>decide(r,'verified',null))}>Verify registration</button>
 <form onSubmit={e=>{e.preventDefault();const reason=String(new FormData(e.currentTarget).get('reason')).trim();run(()=>decide(r,'rejected',reason));}}>
 <label>Correction reason <input required name="reason" maxLength={500} className="border rounded"/></label> <button disabled={busy} className={button}>Reject</button></form></>}</article>)}
 <div className="flex gap-2"><button type="button" disabled={busy} className={button} onClick={refreshPage}>Refresh submissions</button>
 {offset>0&&<button type="button" disabled={busy} onClick={()=>{resetPage();setOffset(offset-50);}}>Previous</button>}
 {rows?.length===50&&<button type="button" disabled={busy} onClick={()=>{resetPage();setOffset(offset+50);}}>Next</button>}</div></section>;
}
