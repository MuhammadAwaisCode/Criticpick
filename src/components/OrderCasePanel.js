'use client';
import {useEffect,useRef,useState} from 'react';
import {createClient} from '@/lib/supabase/client';
import {orderPage,caseNote,caseResult,decisionOptions,rpcError,isOrderId} from '@/lib/order-case-client';
const button='border rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50';
const label=s=>String(s||'').replaceAll('_',' ');
function NoteForm({submit,options,disabled,text}){
 const [note,setNote]=useState(''),[choice,setChoice]=useState('');
 return <form className="space-y-2 mt-3" onSubmit={e=>{e.preventDefault();if(caseNote(note)&&(!options||options.includes(choice)))submit(note.trim(),choice);}}>
 {options&&<select aria-label="Action" required value={choice} onChange={e=>setChoice(e.target.value)} className="border rounded-lg p-2 text-sm"><option value="">Choose action</option>{options.map(o=><option key={o} value={o}>{label(o)}</option>)}</select>}
 <textarea aria-label="Reason or response" required minLength={10} maxLength={2000} value={note} onChange={e=>setNote(e.target.value)} className="block w-full border rounded-lg p-2 text-sm" placeholder="Describe the issue or decision. Do not include sensitive identity or bank details."/>
 <button className={button} disabled={disabled||!caseNote(note)||(options&&!options.includes(choice))}>{text}</button></form>;
}
function CaseInfo({row}){return <div className="space-y-1 text-sm break-words"><p className="font-semibold capitalize">{label(row.case_type)} · {label(row.status)}</p><p className="whitespace-pre-wrap">{row.reason}</p>{row.vendor_response&&<p className="whitespace-pre-wrap">Seller response: {row.vendor_response}</p>}{row.admin_note&&<p className="whitespace-pre-wrap">Review note: {row.admin_note}</p>}</div>}
export default function OrderCasePanel({mode}){
 return <OrderCaseContent key={mode} mode={mode}/>;
}

function OrderCaseContent({mode}){
 const [rows,setRows]=useState(null),[next,setNext]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[search,setSearch]=useState('');
 const db=useRef(null),lock=useRef(true);
 async function rpc(name,args){const {data,error}=await db.current.rpc(name,args);if(error)throw new Error(rpcError(error));return data;}
 async function load(after=null){const data=await rpc(mode==='admin'?'cp_admin_order_cases':'cp_order_portal_items',mode==='admin'?{p_after:after}:{p_mode:mode,p_after:after});const p=orderPage(data,mode);setRows(p.rows);setNext(p.next);}
 async function run(task){if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');try{await task();}catch(e){setError(e.message||'Operation not confirmed.');setRows(null);setNext(null);}finally{setBusy(false);lock.current=false;}}
 useEffect(()=>{
  let active=true;

  async function initialize(){
   try{
    const client=createClient();
    db.current=client;

    const {data,error}=await client.rpc(
     mode==='admin'
      ?'cp_admin_order_cases'
      :'cp_order_portal_items',
     mode==='admin'
      ?{p_after:null}
      :{p_mode:mode,p_after:null}
    );

    if(error)throw new Error(rpcError(error));

    const page=orderPage(data,mode);

    if(active){
     setRows(page.rows);
     setNext(page.next);
    }
   }catch(e){
    if(active){
     setError(e.message||'Operation not confirmed.');
     setRows(null);
     setNext(null);
    }
   }finally{
    if(active){
     lock.current=false;
     setBusy(false);
    }
   }
  }

  initialize();

  return ()=>{
   active=false;
  };
 },[mode]);
 function change(row,note,decision){return run(async()=>{if(!isOrderId(row.id))throw new Error('Invalid record');let result;
 if(mode==='customer'){result=await rpc('cp_order_open_case',{p_item:row.id,p_type:decision,p_reason:note});caseResult(result);if(!['open','reviewing','accepted_for_return','declined','resolved'].includes(result.status))throw new Error('Case status not confirmed.');}
 else if(mode==='vendor'){result=await rpc('cp_order_case_reply',{p_case:row.id,p_revision:row.revision,p_note:note});caseResult(result,row.id,row.revision);}
 else {result=await rpc('cp_admin_order_case_decide',{p_case:row.id,p_revision:row.revision,p_status:decision,p_note:note});caseResult(result,row.id,row.revision,decision);}
 await load();setNotice(mode==='customer'?'Case recorded.':mode==='vendor'?'Seller response recorded.':'Review decision recorded.');});}
 const title=mode==='vendor'?'Order pipeline':mode==='customer'?'Returns and order support':'Order case review';
 return <main className="max-w-6xl mx-auto space-y-5 p-4 sm:p-6"><header><h1 className="text-xl font-bold text-slate-900">{title}</h1><p className="text-sm text-slate-600">{mode==='vendor'?'Your assigned order items, shipment records and customer cases.':mode==='customer'?'Request a return or raise an order issue.':'Review customer cases and record the next action.'}</p></header>
 {error&&<p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}{notice&&<p role="status" className="rounded border p-3 text-sm">{notice}</p>}{busy&&<p role="status" className="text-sm">Loading…</p>}
 <div className="flex flex-wrap items-center gap-2"><input aria-label="Filter current page" placeholder="Filter current page" maxLength={100} className="border rounded-lg p-2 text-sm" value={search} onChange={e=>setSearch(e.target.value)}/><button className={button} disabled={busy} onClick={()=>run(()=>load())}>Refresh / first page</button>{next&&<button className={button} disabled={busy} onClick={()=>run(()=>load(next))}>Next page</button>}</div>
 {rows?.length===0&&<p className="bg-white border rounded-2xl p-12 text-center text-slate-500">{mode==='admin'?'No order cases yet.':'No order items yet.'}</p>}
 <OrderCaseRows rows={rows} search={search} mode={mode} busy={busy} change={change}/>
 </main>;
}


function OrderCaseRows({rows,search,mode,busy,change}){
 return <>
 {rows?.filter(r=>`${r.order_number} ${r.product_name} ${r.status}`.toLowerCase().includes(search.toLowerCase())).map(row=><article key={row.id} className="border bg-white rounded-2xl p-4 space-y-3"><div className="flex flex-wrap justify-between gap-2"><div><h2 className="font-bold">{row.product_name}</h2><p className="text-xs text-slate-600 break-all">{row.order_number}</p></div><p className="text-sm capitalize">{label(row.status)}</p></div>
 {mode==='admin'?<><CaseInfo row={row}/>{decisionOptions(row).length>0&&<NoteForm key={`${row.id}-${row.revision}`} submit={(n,d)=>change(row,n,d)} options={decisionOptions(row)} disabled={busy} text="Record review decision"/>}<p className="text-xs text-slate-500">A review decision does not authorize a refund, return shipment or payout.</p></>:<><p className="text-sm">Quantity: {row.quantity} · Item subtotal: {row.currency} {row.line_total}</p>
 {row.shipments.length>0?<div className="space-y-1"><h3 className="text-sm font-semibold">Shipments (up to 20)</h3>{row.shipments.map(s=><p key={s.id} className="text-xs break-all">{s.shipment_number} · {label(s.status)}{s.tracking_number?` · Tracking: ${s.tracking_number}`:''} · Quantity: {s.quantity}</p>)}</div>:<p className="text-sm text-slate-500">No shipment recorded.</p>}
 {row.cases.map(c=><section key={c.id} className="border-t pt-3"><CaseInfo row={c}/>{mode==='vendor'&&!c.vendor_response&&['open','reviewing'].includes(c.status)&&<NoteForm key={`${c.id}-${c.revision}`} submit={n=>change(c,n)} disabled={busy} text="Send seller response"/>}</section>)}
 {mode==='customer'&&(()=>{const options=['dispute',...(row.status==='delivered'&&row.inventory_state==='consumed'?['return']:[])].filter(t=>!row.cases.some(c=>c.case_type===t));return options.length>0&&<NoteForm key={row.id+'-'+row.cases.length} submit={(n,d)=>change(row,n,d)} options={options} disabled={busy} text="Submit case"/>;})()}</>}
 </article>)}
 </>;
}
