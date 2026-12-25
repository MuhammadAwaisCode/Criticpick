'use client';
import {useState,useEffect,useRef} from 'react';
import {createClient} from '@/lib/supabase/client';
import {marketCurrencies} from '@/services/vendor/market-settings.mjs';
import {isPublicUuid} from '@/lib/public-catalogue-data';

function valid(row){
 return row && [row.id,row.product_id,row.vendor_id].every(isPublicUuid) && row.market_code!=='PK' &&
   Object.hasOwn(marketCurrencies,row.market_code) && marketCurrencies[row.market_code]===row.currency &&
   Number.isSafeInteger(row.revision) && row.revision>0 && Number(row.price)>0 &&
   ['submitted','published','withdrawn','rejected'].includes(row.state);
}
export default function ListingReviews(props){
 return <Panel {...props} key={JSON.stringify([props.owner,props.product])}/>;
}
function Panel({product=null,owner=null,drafts=[]}){
 const [client]=useState(createClient), [rows,setRows]=useState(null), [error,setError]=useState(''), [message,setMessage]=useState('');
 const [reload,setReload]=useState(0), [offset,setOffset]=useState(0), [filter,setFilter]=useState('submitted'), [busy,setBusy]=useState(false);
 const lock=useRef(false);
 function resetPage(){
  setRows(null);
  setError('');
 }

 function refreshPage(){
  resetPage();
  setReload(v=>v+1);
 }

 useEffect(()=>{
   let active=true;
   async function load(){
    try{
     const {data,error}=await client.rpc('cp_listing_reviews_v1',{p_product:product,p_after:offset,p_state:filter});
     if(error||!Array.isArray(data)||data.length>50||data.some(r=>!valid(r)||(product?(r.product_id!==product||r.vendor_id!==owner):r.state!==filter)))throw Error();
     if(active)setRows(data);
    }catch{if(active)setError('Review records could not be loaded.');}
   }
   load();return ()=>{active=false;};
 },[client,product,owner,offset,filter,reload]);
 async function change(row,state,note=null){
   if(lock.current)return;
   lock.current=true;setBusy(true);setMessage('');setError('');
   try{
    const submitting=state==='submitted';
    const {data,error}=submitting?await client.rpc('cp_submit_listing_v1',{p_product:product,p_market:row.market,p_revision:row.revision}):
      await client.rpc('cp_decide_listing_v1',{p_id:row.id,p_decision:state,p_note:note});
    if(error||!valid(data)||data.state!==state||data.revision!==row.revision||data.product_id!==(product||row.product_id)||
       data.vendor_id!==(owner||row.vendor_id)||data.market_code!==(row.market||row.market_code)||Number(data.price)!==Number(row.price)||
       (!submitting&&data.id!==row.id)||(state==='rejected'&&data.reason!==note))throw Error();
    setMessage('Recorded as '+state+'.');setOffset(0);refreshPage();
   }catch{setError('Decision could not be confirmed. Refresh and check the saved revision, product publication and market approval.');}
   finally{lock.current=false;setBusy(false);}
 }
 const button='border rounded px-3 py-2 disabled:opacity-50';
 return <section className="space-y-3 rounded-xl border p-4">
 <h2 className="font-bold">Regional publication</h2>
 {product&&drafts.filter(d=>d.available&&d.revision>0).map(d=><button key={d.market} type="button" disabled={busy||!rows} className={button}
 onClick={()=>change(d,'submitted')}>Submit saved {d.market} revision {d.revision} · {d.currency} {d.price}</button>)}
 {!product&&<label>Queue <select disabled={busy} value={filter} onChange={e=>{resetPage();setOffset(0);setFilter(e.target.value);}}><option value="submitted">Awaiting review</option><option value="published">Published decisions</option></select></label>}
 {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 {!rows&&!error&&<p>Loading reviews…</p>}{rows?.length===0&&<p>No review records on this page.</p>}
 {rows?.map(r=><article className="space-y-2 border-t py-2" key={r.id}>
 <p>{r.market_code} · {r.currency} {r.price} · Revision {r.revision} · {r.state}</p>
 {!product&&<p><a className="underline" href={'/products/'+r.product_id} target="_blank" rel="noreferrer">View public product</a> · {r.product_id}</p>}
 {r.reason&&<p>{r.reason}</p>}
 {!product&&r.state==='submitted'&&<><button type="button" disabled={busy} className={button} onClick={()=>change(r,'published')}>Approve and publish regional price</button>
 <form onSubmit={e=>{e.preventDefault();change(r,'rejected',String(new FormData(e.currentTarget).get('reason')).trim());}}>
 <label>Correction required <input name="reason" required maxLength={500} className="border rounded px-2"/></label> <button disabled={busy} className={button}>Reject</button></form></>}
 {(r.state==='published'||(product&&r.state==='submitted'))&&<button type="button" className={button} disabled={busy} onClick={()=>change(r,'withdrawn')}>Withdraw revision</button>}
 </article>)}
 <div className="flex gap-2"><button type="button" className={button} disabled={busy} onClick={refreshPage}>Refresh reviews</button>
 {offset>0&&<button type="button" disabled={busy} onClick={()=>{resetPage();setOffset(offset-50);}}>Previous</button>}
 {rows?.length===50&&<button type="button" disabled={busy} onClick={()=>{resetPage();setOffset(offset+50);}}>Next</button>}</div></section>;
}
