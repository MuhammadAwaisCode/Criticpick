'use client';
import ListingReviews from '@/components/ListingReviews';
import {useEffect,useRef,useState} from 'react';
import {createClient} from '@/lib/supabase/client';
import {useVendor} from '@/context/VendorContext';
import {marketCurrencies,validMarket,validRevision} from '@/services/vendor/market-settings.mjs';

const pricePattern=/^[0-9]{1,8}(\.[0-9]{1,2})?$/;
function snapshot(data,owner,product){
 if(!owner||data?.vendor_id!==owner||data.product_id!==product||!Array.isArray(data.markets)||data.markets.length>8||
    new Set(data.markets.map(m=>m?.market)).size!==data.markets.length||data.markets.some(m=>!m||!validMarket(m.market)||m.market==='PK'||
    m.currency!==marketCurrencies[m.market]||typeof m.available!=='boolean'||!validRevision(m.revision)||
    (m.revision===0?m.price!==null:typeof m.price!=='string'||!pricePattern.test(m.price)||Number(m.price)<=0)))throw Error('Regional drafts could not be confirmed.');
 return data.markets;
}
export default function RegionalPriceDrafts({product}){
 const {vendorData}=useVendor();
 return vendorData?.id?<Drafts key={vendorData.id+product} product={product} owner={vendorData.id}/>:null;
}
function Drafts({product,owner}){
 const [client]=useState(createClient),[rows,setRows]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 const lock=useRef(false);
 useEffect(()=>{
   let current=true;setRows(null);setError('');
   client.rpc('cp_regional_drafts_v1',{p_product:product}).then(({data,error})=>{
     if(!current)return;
     try{if(error)throw Error();setRows(snapshot(data,owner,product));}catch{setError('Regional pricing is unavailable.');}
   },()=>{if(current)setError('Regional pricing is unavailable.');});
   return ()=>{current=false;};
 },[client,owner,product,reload]);
 async function save(e,row){
   e.preventDefault();if(lock.current)return;
   const values=new FormData(e.currentTarget),price=String(values.get('price')),available=values.has('available');
   lock.current=true;setBusy(true);setError('');setMessage('');
   try {
     if(!pricePattern.test(price)||Number(price)<=0)throw Error('Enter a positive price with up to two decimal places.');
     const {data,error}=await client.rpc('cp_save_regional_draft_v1',{p_product:product,p_market:row.market,p_revision:row.revision,p_price:price,p_available:available});
     if(error)throw Error(error.code==='40001'?'Draft changed. Refresh before retrying.':'Draft save was not confirmed.');
     const next=snapshot(data,owner,product),saved=next.find(m=>m.market===row.market);
     if(saved?.revision!==row.revision+1||Number(saved.price)!==Number(price)||saved.available!==available)throw Error('Draft save was not confirmed.');
     setRows(next);setMessage('Regional draft saved.');
   }catch(e){setError(e.message);}finally{lock.current=false;setBusy(false);}
 }
 return <section className="space-y-3 bg-white rounded-2xl border p-6"><h2 className="font-bold">Regional price drafts</h2>
 <p className="text-sm">Prepare prices and availability for approved markets. Drafts stay private.</p>
 {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 {!rows&&!error&&<p>Loading regional drafts…</p>}{rows?.length===0&&<p>No approved international markets.</p>}
 {rows?.map(row=><form key={row.market+row.revision} onSubmit={e=>save(e,row)} className="flex flex-wrap items-center gap-3 border-t pt-3">
 <label>{row.market} price ({row.currency}) <input className="border rounded p-2" name="price" required inputMode="decimal" defaultValue={row.price||''}/></label>
 <label><input type="checkbox" name="available" defaultChecked={row.available}/> Available in draft</label><button disabled={busy} className="border rounded p-2">Save draft</button></form>)}
 <button type="button" disabled={busy} className="underline" onClick={()=>{setMessage('');setReload(x=>x+1);}}>Refresh drafts</button><ListingReviews product={product} owner={owner} drafts={rows||[]}/></section>;
}
