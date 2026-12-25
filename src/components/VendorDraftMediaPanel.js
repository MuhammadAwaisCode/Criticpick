'use client';
import CritipickImage from 'next/image';
import {useCallback,useEffect,useRef,useState} from 'react';
import {listDraftMedia,changeDraftMedia,reorderDraftMedia} from '@/actions/vendorProductMediaActions';
export default function VendorDraftMediaPanel({productId}){
 const [rows,setRows]=useState(null),[busy,setBusy]=useState(true),[pending,setPending]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState('');
 const lock=useRef(false);
 const reload=useCallback(async()=>{
  const result=await listDraftMedia(productId);
  if(!result.success)throw Error(result.error);
  return result.images;
 },[productId]);
 useEffect(()=>{
  let active=true;

  reload()
   .then(r=>{if(active)setRows(r);})
   .catch(e=>{if(active)setError(e.message);})
   .finally(()=>{if(active)setBusy(false);});

  return ()=>{active=false;};
 },[reload]);
 async function run(fn){if(lock.current)return;lock.current=true;setBusy(true);setError('');setMessage('');try{await fn();}catch(e){setError(e.message||'Operation not confirmed.');}finally{lock.current=false;setBusy(false);}}
 function select(e,replaceRow=null){const file=e.target.files?.[0];e.target.value='';if(!file||pending||busy||!rows)return;setError('');if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<1||file.size>3*1024*1024){setError('Select a JPEG, PNG or WebP image up to 3 MiB.');return;}if(replaceRow){
    if(!rows.some(row=>row.id===replaceRow.id))return;

    setPending({
      file,
      id:crypto.randomUUID(),
      order:replaceRow.sort_order,
      oldImageId:replaceRow.id
    });

    setMessage(
      'Replacement selected. Existing image remains saved until upload succeeds.'
    );

    return;
  }

  const order=Array.from({length:10},(_,i)=>i).find(i=>!rows.some(r=>r.sort_order===i));if(order===undefined||rows.length>=10){setError('Remove an image before adding another.');return;}setPending({file,id:crypto.randomUUID(),order});setMessage('Image selected. Upload to save it.');}
 async function upload(){if(!pending)return;await run(async()=>{const params=new URLSearchParams({productId,imageId:pending.id,sortOrder:String(pending.order)});if(pending.oldImageId){
    params.set('oldImageId',pending.oldImageId);
  }

  const endpoint=pending.oldImageId
    ?'/api/vendor/product-images/replace'
    :'/api/vendor/product-images';

  const response=await fetch(endpoint+'?'+params,{method:'POST',headers:{'Content-Type':pending.file.type},body:pending.file,credentials:'same-origin',cache:'no-store'});const result=await response.json();if(!response.ok||result.success!==true||typeof result.imageId!=='string')throw Error(result.error||'Upload not confirmed. Retry the same image.');setPending(null);

  setMessage(
    pending.oldImageId
      ?'Image replaced and verified.'
      :'Image saved.'
  );try{setRows(await reload());}catch(e){setRows(null);throw e;}});}
 async function change(id,operation){if(pending)return;if(operation==='remove'&&!window.confirm('Remove this image from the product draft?'))return;await run(async()=>{const result=await changeDraftMedia(productId,id,operation);if(!result.success)throw Error(result.error);setMessage(operation==='remove'?'Image removed from draft.':'Primary image updated.');try{setRows(await reload());}catch(e){setRows(null);throw e;}});}

 async function move(id,direction) {
   if (pending || busy || lock.current || !rows) return;

   const expected = rows.map(row=>row.id);
   const index = expected.indexOf(id);
   const next = index + direction;

   if (
     index < 0 ||
     next < 0 ||
     next >= expected.length
   ) return;

   const order = [...expected];

   [order[index],order[next]] =
     [order[next],order[index]];

   await run(async()=>{
     const result = await reorderDraftMedia(
       productId,expected,order
     );

     try {
       setRows(await reload());
     } catch(error) {
       setRows(null);
       throw error;
     }

     if (!result.success) {
       throw Error(result.error);
     }

     setMessage('Image ordering saved.');
   });
 }

 return <section className="bg-white border rounded-2xl p-6 space-y-4"><div className="flex justify-between gap-3"><div><h2 className="font-bold">Product images</h2><p className="text-xs text-slate-500">Private draft media · JPEG, PNG or WebP · 3 MiB each · 10 maximum</p></div><button type="button" className="border rounded-lg px-3 text-xs" disabled={busy} onClick={()=>run(async()=>setRows(await reload()))}>Refresh</button></div>{error&&<p role="alert" className="text-sm text-red-700">{error}</p>}{message&&<p role="status" className="text-sm text-green-700">{message}</p>}{busy&&<p className="text-xs">Processing…</p>}{rows&&<><p className="text-xs">{rows.length}/10 images</p><div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{rows.map(row=><div key={row.id} className="border rounded-xl p-2 space-y-2"><CritipickImage width={400} height={400} unoptimized alt="Product draft image" className="w-full aspect-square h-auto object-contain bg-slate-50 rounded" src={`/api/vendor/product-image-preview?${new URLSearchParams({productId,imageId:row.id})}`} loading="lazy"/>{row.is_main?<p className="text-xs font-semibold text-green-700">Primary image</p>:<button type="button" disabled={busy||!!pending} className="text-xs underline" onClick={()=>change(row.id,'primary')}>Set primary</button>}<div className="flex gap-2 flex-wrap">
    <button
      type="button"
      disabled={busy||!!pending||rows[0]?.id===row.id}
      className="text-xs border rounded px-2 py-1 disabled:opacity-50"
      onClick={()=>move(row.id,-1)}
    >
      Move earlier
    </button>
    <button
      type="button"
      disabled={busy||!!pending||rows[rows.length-1]?.id===row.id}
      className="text-xs border rounded px-2 py-1 disabled:opacity-50"
      onClick={()=>move(row.id,1)}
    >
      Move later
    </button>
  </div>
  <button type="button" disabled={busy||!!pending} className="block text-xs text-red-700" onClick={()=>change(row.id,'remove')}>Remove</button>

  <label className="block text-xs">
    Replace image
    <input
      type="file"
      accept="image/jpeg,image/png,image/webp"
      disabled={busy||!!pending}
      onChange={event=>select(event,row)}
      className="block w-full mt-1 text-xs"
    />
  </label></div>)}</div>{rows.length<10&&!pending&&<label className="block text-xs">Add image<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className="block mt-2" onChange={select}/></label>}</>}{pending&&<div className="flex flex-wrap gap-2 items-center"><span className="text-xs break-all">{pending.file.name}</span><button type="button" disabled={busy} className="bg-slate-900 text-white px-3 py-2 rounded-lg text-xs" onClick={upload}>Upload / retry</button><p className="text-xs text-slate-500">Keep this page open to retry the same upload if necessary.</p></div>}</section>;
}
