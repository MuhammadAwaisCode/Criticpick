'use client';
import CategorySelector from '@/components/CategorySelector';
import {useEffect,useState,useRef} from 'react';
import Link from 'next/link';
import {useParams} from 'next/navigation';
import {getVendorProduct} from '@/actions/vendorOperationsActions';
import {listCatalogueCategories} from '@/actions/vendorCatalogueActions';
import {saveCompleteProduct,getCompleteProduct} from '@/actions/vendorProductEngineActions';
import RegionalPriceDrafts from '@/components/RegionalPriceDrafts';
import VendorStockEditor from '@/components/VendorStockEditor';
import VendorDraftMediaPanel from '@/components/VendorDraftMediaPanel';
import VendorVariantEditor from '@/components/VendorVariantEditor';
export default function EditProductPage(){
 const {id}=useParams(); return <Editor key={id} id={id}/>;
}
function Editor({id}){
 const [form,setForm]=useState(null),[categories,setCategories]=useState([]),[busy,setBusy]=useState(true),[message,setMessage]=useState(''),[error,setError]=useState('');const lock=useRef(false);
 const pendingSave=useRef(null);
 const [saveUncertain,setSaveUncertain]=useState(false);
 useEffect(()=>{
   let alive=true;

   async function load(){
     try{
       const [p,c]=await Promise.all([
         getVendorProduct(id),
         listCatalogueCategories()
       ]);

       if(!alive)return;
       if(!p.success)throw Error(p.error);

       let x=p.product;
       let d=null;
       let revision=0;
       let youtubeVideoId=null;

       if(x.is_approved===false){
         const complete=await getCompleteProduct(id);

         if(!complete.success){
           throw Error(complete.error);
         }

         x=complete.product;
         d=complete.details;
         revision=complete.revision;
         youtubeVideoId=complete.youtubeVideoId;
       }

       if(!alive)return;

       setForm({
         title:x.title||'',
         description:x.description||'',
         sku:x.sku||'',
         slug:x.slug||'',
         categoryId:x.category_id||'',
         price:x.price==null?'':String(x.price),
         editable:x.is_approved===false,
         revision,
         youtubeUrl:youtubeVideoId
           ?'https://www.youtube.com/watch?v='+youtubeVideoId
           :'',
         comparePrice:d?.compare_price==null
           ?'':String(d.compare_price),
         tagsText:(d?.tags||[]).join('\n'),
         metaKeywords:d?.meta_keywords||'',
         crossBorder:d?.cross_border_requested===true,
         weight:d?.weight==null?'':String(d.weight),
         weightUnit:d?.weight_unit||'kg',
         dimLength:d?.length_cm==null
           ?'':String(d.length_cm),
         dimWidth:d?.width_cm==null
           ?'':String(d.width_cm),
         dimHeight:d?.height_cm==null
           ?'':String(d.height_cm)
       });

       if(c.success){
         setCategories(c.categories);
       }else{
         setError(c.error);
       }

     }catch(error){
       if(alive){
         setError(error.message||'Could not load product.');
       }
     }finally{
       if(alive)setBusy(false);
     }
   }

   load();

   return()=>{alive=false;};
 },[id]);

 async function save(e){
   e.preventDefault();

   if(lock.current||!form?.editable)return;

   lock.current=true;
   setBusy(true);
   setMessage('');
   setError('');

   const retrying=!!pendingSave.current;

   try{
     if(!pendingSave.current){
       pendingSave.current={
         ...form,
         productId:id,
         requestId:crypto.randomUUID(),
         tags:form.tagsText.split('\n')
           .map(t=>t.trim()).filter(Boolean)
       };
     }

     const r=await saveCompleteProduct(
       pendingSave.current
     );

     if(!r.success||r.productId!==id){
       if(r.rejected&&!retrying){
         pendingSave.current=null;
         setSaveUncertain(false);
       }else{
         setSaveUncertain(true);
       }

       setError(r.error||'Save not confirmed.');
       return;
     }

     pendingSave.current=null;
     setSaveUncertain(false);

     setForm(f=>({
       ...f,revision:r.revision
     }));

     setMessage('Product draft and attributes saved.');

   }catch{
     setSaveUncertain(!!pendingSave.current);
     setError('Save not confirmed. Retry pending request.');
   }finally{
     lock.current=false;
     setBusy(false);
   }
 }
 const change=e=>setForm(f=>({...f,[e.target.name]:e.target.value})); const input='block w-full border rounded-xl px-3 py-2 text-sm';
 return <div className="max-w-4xl mx-auto space-y-5 pb-12"><Link href="/vendoradmin/products" className="text-xs font-semibold">← Back to products</Link><h1 className="text-xl font-bold text-slate-900">Product details</h1>{error&&<p role="alert" className="text-sm text-red-700">{error}</p>}{message&&<p role="status" className="text-sm text-green-700">{message}</p>}{busy&&!form&&<p>Loading product…</p>}{form&&<><form onSubmit={save} className="bg-white border rounded-2xl p-6 space-y-4"><fieldset disabled={busy||!form.editable||saveUncertain} className="grid sm:grid-cols-2 gap-4"><label>Title<input className={input} name="title" required maxLength={255} value={form.title} onChange={change}/></label><CategorySelector rows={categories} value={form.categoryId} onSelect={categoryId=>setForm(previous=>({...previous,categoryId}))} className={input} /><label>SKU<input className={input} name="sku" required maxLength={100} value={form.sku} onChange={change}/></label><label>Slug<input className={input} name="slug" required maxLength={100} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={form.slug} onChange={change}/></label><label>Price (PKR)<input className={input} name="price" required inputMode="decimal" value={form.price} onChange={change}/></label><label className="sm:col-span-2">Description<textarea className={input} name="description" rows={5} maxLength={20000} value={form.description} onChange={change}/></label>{form.editable&&<>
    {[
      ['Compare price (PKR)','comparePrice'],
      ['Weight','weight'],
      ['Length (cm)','dimLength'],
      ['Width (cm)','dimWidth'],
      ['Height (cm)','dimHeight']
    ].map(([label,name])=>(
      <label key={name}>
        {label}
        <input
          className={input}
          name={name}
          inputMode="decimal"
          value={form[name]}
          onChange={change}
        />
      </label>
    ))}

    <label className="sm:col-span-2">
      Official YouTube Video (Optional)
      <input
        type="url"
        maxLength={500}
        name="youtubeUrl"
        value={form.youtubeUrl}
        onChange={change}
        className={input}
        placeholder="https://youtu.be/..."
      />
    </label>

    <label>
      Weight unit
      <select
        className={input}
        name="weightUnit"
        value={form.weightUnit}
        onChange={change}
      >
        {['kg','g','lb','oz'].map(unit=>(
          <option key={unit} value={unit}>
            {unit}
          </option>
        ))}
      </select>
    </label>

    <label className="sm:col-span-2">
      Product tags (one per line)
      <textarea
        className={input}
        name="tagsText"
        rows={4}
        maxLength={1830}
        value={form.tagsText}
        onChange={change}
      />
    </label>

    <label className="sm:col-span-2">
      SEO meta keywords
      <textarea
        className={input}
        name="metaKeywords"
        maxLength={2000}
        value={form.metaKeywords}
        onChange={change}
      />
    </label>

    <label className="flex items-center gap-2 sm:col-span-2">
      <input
        type="checkbox"
        checked={form.crossBorder}
        onChange={e=>setForm(f=>({
          ...f,crossBorder:e.target.checked
        }))}
      />
      Request cross-border selling
    </label>
  </>}
  </fieldset>{form.editable?<button disabled={busy} className="bg-slate-900 text-white px-4 py-2 rounded-xl text-sm disabled:opacity-50">{busy?'Saving…':saveUncertain?'Retry pending save':'Save Product Draft'}</button>:<p className="text-sm text-slate-600">Approved listings are read-only here.</p>}</form>{form.editable&&<>
    <VendorDraftMediaPanel key={id} productId={id}/>
    <VendorVariantEditor
      key={id+"-variants"}
      productId={id}
    />
  </>}<section className="bg-white border rounded-2xl p-6 space-y-3"><h2 className="font-bold">Inventory</h2><VendorStockEditor productId={id}/></section><RegionalPriceDrafts product={id}/></>}</div>;
}
