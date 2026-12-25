'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {createClient} from '@/lib/supabase/client';
import {rpcError} from '@/lib/order-case-client';
import {logisticsPage,requestConfirmed,requestInput} from '@/lib/logistics-request-client';
const button='rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-50';
function Candidate({row,busy,submit}){
 const [warehouse,setWarehouse]=useState('');
 const selected=row.warehouses.find(w=>w.id===warehouse);
 return <article className="border rounded-xl p-4 space-y-2 bg-white"><h3 className="font-semibold">{row.product_name}</h3><p className="text-xs break-all">{row.order_number} · {row.quantity} item(s)</p>
 {row.warehouses.length===0?<p className="text-sm">No active pickup location for this seller.</p>:<form className="space-y-2" onSubmit={e=>{e.preventDefault();if(selected)submit(row,warehouse);}}><label className="block text-sm">{row.request_kind==='dispatch'?'Pickup location':'Return destination'}<select required className="block border rounded-lg p-2 w-full" value={warehouse} onChange={e=>setWarehouse(e.target.value)}><option value="">Choose warehouse</option>{row.warehouses.map(w=><option key={w.id} value={w.id}>{w.warehouse_name} · {w.city}</option>)}</select></label>{selected&&<p className="text-xs">PostEx warehouse mapping: {selected.postex_mapping_ready?'Registered in database':'Not registered or inactive'}</p>}<button disabled={busy||!selected} className={button}>Record {row.request_kind==='dispatch'?'dispatch':'return pickup'} request</button></form>}</article>;
}
export default function LogisticsRequestPanel(props){
 return <Panel {...props} key={props.mode}/>;
}
function Panel({mode}){
 const [candidates,setCandidates]=useState(null),[requests,setRequests]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const db=useRef(null),lock=useRef(true),pending=useRef(null);
 const rpc=useCallback(async (name,args)=>{const {data,error}=await db.current.rpc(name,args);if(error)throw new Error(rpcError(error));return data;},[]);
 const readPage=useCallback(async (kind,after=null)=>{const result=await rpc(kind==='candidates'?'cp_logistics_candidates':'cp_logistics_request_list',{p_mode:mode,p_after:after});
  return logisticsPage(result,kind);
 },[mode,rpc]);

 async function load(kind,after=null){
  const page=await readPage(kind,after);

  if(kind==='candidates')setCandidates(page);
  else setRequests(page);
 }
 const refresh=useCallback(async (isActive=()=>true)=>{
  const [items,history]=await Promise.all([
   readPage('candidates'),
   readPage('requests')
  ]);

  if(!isActive())return;

  setCandidates(items);
  setRequests(history);
  pending.current=null;
 },[readPage]);
 async function run(task){if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');try{await task();}catch(e){setError(e.message||'Operation not confirmed. Refresh.');setCandidates(null);setRequests(null);}finally{lock.current=false;setBusy(false);}}
 useEffect(()=>{
  let active=true;

  async function initialize(){
   db.current=createClient();
   await refresh(()=>active);
  }

  initialize()
   .catch(e=>{
    if(active){
     setError(
      e?.message||'Operation not confirmed. Refresh.'
     );
    }
   })
   .finally(()=>{
    if(active){
     lock.current=false;
     setBusy(false);
    }
   });

  return ()=>{active=false;};
 },[refresh]);
 function submit(row,warehouse){run(async()=>{const signature=JSON.stringify([row.id,row.request_kind,warehouse]);if(pending.current&&pending.current.signature!==signature)throw new Error('Refresh request history before creating a different request.');pending.current??={id:crypto.randomUUID(),signature};const id=pending.current.id;requestConfirmed(await rpc('cp_logistics_request',requestInput(row,warehouse,id)),id,'requested');await refresh();setNotice('Internal logistics request recorded. No courier booking was made.');});}
 function withdraw(row){run(async()=>{requestConfirmed(await rpc('cp_logistics_withdraw',{p_mode:mode,p_request:row.id}),row.id,'withdrawn');await refresh();setNotice('Internal request withdrawn. No shipment or order was cancelled.');});}
 return <main className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5"><header><Link className="underline text-sm" href={mode==='vendor'?'/vendoradmin/shipping':'/superadmin/order-cases'}>Back</Link><h1 className="text-xl font-bold mt-2">{mode==='vendor'?'Dispatch preparation':'Logistics request review'}</h1><p className="text-sm text-slate-600">Internal requests for the operations team. These records do not book a parcel, confirm delivery or authorize a refund.</p></header>
 {error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}{notice&&<p role="status" className="text-sm">{notice}</p>}{busy&&<p role="status" className="text-sm">Loading…</p>}
 <button className={button} disabled={busy} onClick={()=>run(refresh)}>Refresh / first pages</button>
 <section className="space-y-3"><h2 className="font-bold">{mode==='vendor'?'Items eligible for dispatch preparation':'Accepted returns eligible for pickup preparation'}</h2>{candidates?.rows.length===0&&<p className="text-sm text-slate-500">No eligible items on this page.</p>}{candidates?.rows.map(row=><Candidate key={row.id} row={row} busy={busy} submit={submit}/>)}{candidates?.next&&<button className={button} disabled={busy} onClick={()=>run(()=>load('candidates',candidates.next))}>Next eligible items</button>}</section>
 <section className="space-y-3"><h2 className="font-bold">Request history</h2>{requests?.rows.length===0&&<p className="text-sm text-slate-500">No internal logistics requests recorded.</p>}{requests?.rows.map(r=><article key={r.id} className="border bg-white rounded-xl p-4 space-y-2 text-sm"><h3 className="font-semibold">{r.product_name} · {r.request_kind.replaceAll('_',' ')}</h3><p className="break-all text-xs">{r.order_number} · {r.quantity} item(s)</p><p>{r.warehouse_name} · {r.city}</p><p>Request: {r.status==='requested'?'Recorded — not booked':'Withdrawn'}</p><p>Order: {r.order_status.replaceAll('_',' ')} · Item: {r.item_status.replaceAll('_',' ')}</p>{r.status==='requested'&&<><p>Current eligibility: {r.item_ready?'Eligible for preparation':'No longer eligible'}</p><p>PostEx warehouse mapping: {r.postex_mapping_ready?'Registered in database':'Not registered or inactive'}</p>{(mode==='admin'||r.request_kind==='dispatch')&&<button className={button} disabled={busy} onClick={()=>withdraw(r)}>Withdraw internal request</button>}</>}</article>)}{requests?.next&&<button className={button} disabled={busy} onClick={()=>run(()=>load('requests',requests.next))}>Next requests</button>}</section></main>;
}
