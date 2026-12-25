'use client';
import TaxEvidence from '@/components/TaxEvidence';
import {useState,useEffect,useRef} from 'react';
import {createClient} from '@/lib/supabase/client';
import {warehouseCountries as jurisdictions} from '@/lib/vendor-warehouses.mjs';
const countries=new Intl.DisplayNames(['en'],{type:'region'});
const numberPattern=/^[A-Za-z0-9][A-Za-z0-9 ./-]{0,63}$/;
function records(data,owner){
 if(!owner||data?.vendor_id!==owner||!Array.isArray(data.drafts)||data.drafts.length>jurisdictions.length||
    new Set(data.drafts.map(row=>row?.jurisdiction)).size!==data.drafts.length||
    data.drafts.some(row=>!row||!jurisdictions.includes(row.jurisdiction)||typeof row.registration_number!=='string'||
    !numberPattern.test(row.registration_number)||!Number.isSafeInteger(row.revision)||row.revision<1))throw Error('Tax draft response could not be confirmed.');
 return data.drafts;
}
export default function TaxDrafts({owner}){
  return <TaxDraftContent key={owner ?? 'unavailable'} owner={owner}/>;
}

function TaxDraftContent({owner}){
 const [client]=useState(createClient),[rows,setRows]=useState(null),[country,setCountry]=useState('PK'),[number,setNumber]=useState(''),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[status,setStatus]=useState(''),[reload,setReload]=useState(0),lock=useRef(false);
 const row=rows?.find(r=>r.jurisdiction===country);
 useEffect(()=>{
  let current=true;
  client.rpc('cp_tax_drafts_v1').then(({data,error})=>{
   if(!current)return;
   try{if(error)throw Error();setRows(records(data,owner));}catch{setError('Tax drafts are unavailable.');}
  },()=>{if(current)setError('Tax drafts are unavailable.');});
  return ()=>{current=false;};
 },[client,owner,reload]);
 const [numberSource,setNumberSource]=useState({row,country});

 if(numberSource.row!==row||numberSource.country!==country){
  setNumberSource({row,country});
  setNumber(row?.registration_number||'');
 }

 function reloadDrafts(){
  if(lock.current)return;
  setRows(null);
  setError('');
  setStatus('');
  setReload(x=>x+1);
 }
 async function save(){
  if(lock.current||!rows)return;setStatus('');setError('');
  const value=number.trim();
  if(!numberPattern.test(value)){setError('Enter a registration number of up to 64 characters.');return;}
  lock.current=true;setBusy(true);
  try{
   const revision=row?.revision||0;
   const {data,error}=await client.rpc('cp_save_tax_draft_v1',{p_jurisdiction:country,p_number:value,p_revision:revision});
   if(error)throw Error(error.code==='40001'?'Tax draft changed. Reload before retrying.':'Tax draft save was not confirmed.');
   const list=records(data,owner),saved=list.find(r=>r.jurisdiction===country);
   if(saved?.revision!==revision+1||saved.registration_number!==value)throw Error('Tax draft save was not confirmed.');
   setRows(list);setStatus('Private tax draft saved.');
  }catch(e){setError(e.message);}finally{lock.current=false;setBusy(false);}
 }
 return <section className="space-y-2 text-sm"><h3 className="font-bold">Tax / VAT registration draft</h3>
 <p>Save a private registration number for each jurisdiction. Submit evidence against the saved revision for review.</p>
 <label className="block">Jurisdiction<select disabled={busy||!rows} className="block w-full border rounded p-2" value={country} onChange={e=>{setCountry(e.target.value);setStatus('');}}>{jurisdictions.map(c=><option key={c} value={c}>{countries.of(c)}</option>)}</select></label>
 <label className="block">Registration number<input disabled={busy||!rows} type="text" autoComplete="off" maxLength={64} className="block w-full border rounded p-2" value={number} onChange={e=>setNumber(e.target.value)}/></label>
 <button type="button" className="border rounded p-2" disabled={busy||!rows} onClick={save}>Save tax draft</button>
 <button type="button" className="ml-2 underline" disabled={busy} onClick={reloadDrafts}>Reload drafts</button>
 {!rows&&!error&&<p>Loading tax drafts…</p>}{error&&<p role="alert">{error}</p>}{status&&<p role="status">{status}</p>}<TaxEvidence key={country} owner={owner} country={country} revision={row?.revision}/></section>;
}
