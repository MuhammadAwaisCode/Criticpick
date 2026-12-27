'use client';
import CritipickImage from 'next/image';
import ListingReviews from '@/components/ListingReviews';
import ProductVideo from '@/components/ProductVideo';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {createClient} from '@/lib/supabase/client';
import {isUuid} from '@/lib/vendor-catalogue-input';
const button='rounded-lg border px-3 py-2 text-sm disabled:opacity-50';
const checks={vendor_valid:'Active vendor',category_valid:'Active category',currency_valid:'Active PKR currency',details_valid:'Product information',inventory_valid:'Inventory recorded and valid',images_valid:'Registered and server-validated images'};
export default function ProductPublication(){
 const [rows,setRows]=useState(null),[next,setNext]=useState(null),[detail,setDetail]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(true);
 const [status,setStatus]=useState('draft');
 const [search,setSearch]=useState('');
 const [searchInput,setSearchInput]=useState('');
 const [cursors,setCursors]=useState([null]);
 const db=useRef(null),lock=useRef(true);
 const rpc=useCallback(async (name,args)=>{const {data,error}=await db.current.rpc(name,args);if(error)throw new Error(error.code==='42501'?'Active superadmin MFA session required.':error.code==='40001'?'Product changed. Review the latest version before publishing.':'Operation not confirmed. Refresh and review before retrying.');return data;},[]);

 const load=useCallback(async (
  pages=[null],
  filter='draft',
  term='',
  isActive=()=>true
 )=>{
  let history=[...pages];
  let data;

  while(true){
   const after=history[history.length-1];

   data=await rpc('cp_admin_product_queue_v2',{
    p_after:after,
    p_status:filter,
    p_search:term
   });

   if(!Array.isArray(data)||data.length>51||
      data.some(p=>!isUuid(p?.id))||
      new Set(data.map(p=>p.id)).size!==data.length)
    throw new Error('Invalid queue response.');

   if(!isActive())return;

   if(data.length||history.length===1)break;
   history=history.slice(0,-1);
  }

  setRows(data.slice(0,50));
  setNext(data.length===51?data[49].id:null);
  setCursors(history);
  setStatus(filter);
  setSearch(term);
  setDetail(null);
 },[rpc]);
 async function open(id){setDetail(null);const data=await rpc('get_product_publication_readiness',{p_product_id:id});if(data?.product_id!==id||typeof data.ready!=='boolean'||!data.snapshot?.product||!Array.isArray(data.snapshot.images)||!/^[0-9a-f]{64}$/.test(data.review_token||''))throw new Error('Review snapshot not confirmed.');setDetail(data);}
 async function run(task){if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{await task();}catch(e){setMessage(e.message||'Operation not confirmed.');}finally{lock.current=false;setBusy(false);}}
 useEffect(()=>{
  let active=true;

  async function initialize(){
   db.current=createClient();
   await load([null],'draft','',()=>active);
  }

  initialize()
   .catch(e=>{
    if(active)setMessage(e?.message||'Operation not confirmed.');
   })
   .finally(()=>{
    if(active){
     lock.current=false;
     setBusy(false);
    }
   });

  return ()=>{active=false;};
 },[load]);
 async function decide(publish){const id=detail?.product_id;if(!isUuid(id)|| (publish&&detail.ready!==true))return;if(!window.confirm(publish?'Publish this reviewed product?':'Withdraw this product from public sale?'))return;
 await run(async()=>{const result=await rpc('set_product_publication',{p_product_id:id,p_publish:publish,p_expected_review_token:publish?detail.review_token:null});if(result?.product_id!==id||result.status!==(publish?'published':'withdrawn'))throw new Error('Decision not confirmed. Reload before retrying.');setDetail(null);
 try{
  await load(cursors,status,search);
  setMessage(publish?'Publication recorded.':'Product withdrawn.');
 }catch{
  setRows(null);
  setNext(null);
  setMessage('Decision recorded, but the queue could not refresh. Use Refresh.');
 }});}
 const product=detail?.snapshot?.product;
 return <main className="mx-auto max-w-6xl space-y-5 p-6"><Link href="/superadmin/catalogue" className="underline text-sm">Catalogue administration</Link><header><h1 className="text-xl font-bold">Product publication centre</h1><p className="text-sm text-slate-600">Review managed product drafts and published listings.</p></header>
 {message&&<p role="status" className="rounded border p-3 text-sm">{message}</p>}{busy&&<p role="status" className="text-sm">Loading…</p>}
 <section className="rounded-xl border p-4 space-y-3">

 <div className="flex flex-wrap gap-2">
  {['draft','approved','all'].map(filter=>(
   <button key={filter} type="button"
    aria-pressed={status===filter}
    className={button+(status===filter?' bg-purple-800 text-white':'')}
    disabled={busy}
    onClick={()=>run(()=>load([null],filter,search))}>
    {filter==='draft'?'Draft':filter==='approved'?'Approved':'All'}
   </button>
  ))}
 </div>

 <form className="flex flex-wrap gap-2"
  onSubmit={e=>{
   e.preventDefault();
   run(()=>load([null],status,searchInput.trim()));
  }}>
  <input
   type="search"
   aria-label="Search products"
   placeholder="Search product name or SKU"
   maxLength={100}
   value={searchInput}
   disabled={busy}
   onChange={e=>setSearchInput(e.target.value)}
   className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm"
  />
  <button type="submit" className={button} disabled={busy}>
   Search
  </button>
  <button type="button" className={button} disabled={busy}
   onClick={()=>run(async()=>{
    await load([null],status,'');
    setSearchInput('');
   })}>
   Clear
  </button>
 </form>

 <div className="flex flex-wrap items-center gap-2">
  <button className={button} disabled={busy}
   onClick={()=>run(()=>load(cursors,status,search))}>
   Refresh
  </button>

  <button className={button}
   disabled={busy||cursors.length<=1}
   onClick={()=>run(()=>load(cursors.slice(0,-1),status,search))}>
   Previous
  </button>

  <span className="px-2 text-sm font-medium">
   Page {cursors.length}
  </span>

  <button className={button} disabled={busy||!next}
   onClick={()=>run(()=>load([...cursors,next],status,search))}>
   Next
  </button>
 </div>
 {rows&&rows.length===0&&<p className="text-sm text-slate-600">No products match the selected filter and search.</p>}{rows?.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-t pt-3"><div><p className="font-semibold">{p.title}</p><p className="text-xs text-slate-600">{p.sku} · {p.currency} {p.price} · {p.is_approved===true?'Approved':'Draft'}</p></div><button className={button} disabled={busy} onClick={()=>run(()=>open(p.id))}>Review details</button></div>)}</section>
 {product&&<section className="space-y-4 rounded-xl border p-4"><div><h2 className="text-lg font-bold">{product.title}</h2><p className="text-sm">SKU: {product.sku} · {product.currency} {product.price}</p><p className="whitespace-pre-wrap break-words text-sm">{product.description}</p></div><div className="grid gap-2 sm:grid-cols-2">{Object.entries(checks).map(([k,label])=><p key={k} className="rounded border p-2 text-sm">{label}: <strong>{detail.snapshot[k]===true?'Passed':'Requires attention'}</strong></p>)}</div><p className="text-sm">Available stock: {detail.snapshot.inventory?detail.snapshot.inventory.stock-detail.snapshot.inventory.reserved_quantity:'Not recorded'}</p>
 {detail.snapshot.youtube_video_id&&(
    <div className="max-w-xl space-y-2">
      <h3 className="text-sm font-semibold">
        Official product video
      </h3>
      <ProductVideo
        key={detail.snapshot.youtube_video_id}
        videoId={detail.snapshot.youtube_video_id}
      />
    </div>
 )}
 <div className="grid gap-3 sm:grid-cols-3">{detail.snapshot.images.map(img=><figure key={img.image_id} className="rounded border p-2"><CritipickImage width={400} height={400} unoptimized loading="eager" className="aspect-square h-auto w-full object-contain" alt={img.alt_text||'Product image'} src={`/api/admin/product-image-preview?productId=${product.id}&imageId=${img.image_id}`}/><figcaption className="text-xs">{img.is_main?'Primary · ':''}{img.valid===true?'Validated':'Requires validated upload'}</figcaption></figure>)}</div>
 <div className="flex gap-2">{product.is_approved===true?<button className={button} disabled={busy} onClick={()=>decide(false)}>Withdraw listing</button>:<button className={`${button} bg-purple-800 text-white`} disabled={busy||detail.ready!==true} onClick={()=>decide(true)}>Approve and publish</button>}<button className={button} disabled={busy} onClick={()=>run(()=>open(product.id))}>Refresh review</button></div></section>}
 <ListingReviews/>
 </main>;
}
