'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, FileSpreadsheet, ImagePlus, UploadCloud, AlertCircle } from 'lucide-react';
import {listCatalogueCategories} from '@/actions/vendorCatalogueActions';
import {saveCompleteProduct} from '@/actions/vendorProductEngineActions';
import {getVendorInventory,saveVendorInventory} from '@/actions/vendorInventoryActions';
import {templateCsv,prepareRows,importRow} from '@/lib/vendor-bulk-import.mjs';

const button='rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50';
const api={
 save:saveCompleteProduct,inventory:getVendorInventory,stock:saveVendorInventory,
 async image(productId,imageId,sortOrder,file){
  const q=new URLSearchParams({productId,imageId,sortOrder:String(sortOrder)});
  const response=await fetch('/api/vendor/product-images?'+q,{method:'POST',headers:{'Content-Type':file.type},body:file,credentials:'same-origin',cache:'no-store'});
  const data=await response.json();
  return response.ok&&data?.success===true?data:{success:false,error:data?.error||'Image registration not confirmed.'};
 }
};
export default function BulkProductsPage(){
 const [categories,setCategories]=useState(null),[file,setFile]=useState(null),[images,setImages]=useState([]),[rows,setRows]=useState([]),[results,setResults]=useState({}),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 useEffect(()=>{let active=true;listCatalogueCategories().then(r=>{if(active){if(r.success)setCategories(r.categories);else setError(r.error);}}).catch(()=>{if(active)setError('Categories unavailable.');});return()=>{active=false;};},[]);
 const reset=()=>{setRows([]);setResults({});setError('');};
 const download=()=>{
  const url=URL.createObjectURL(new Blob([templateCsv],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='criticpick-product-template.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 async function preview(){
  if(lock.current)return;lock.current=true;setBusy(true);reset();
  try{if(!file||file.size>2*1024*1024)throw Error('Select a CSV up to 2 MiB.');if(!categories)throw Error('Categories not loaded.');setRows(prepareRows(await file.text(),categories,images));}
  catch(e){setError(e.message||'CSV validation failed.');}
  finally{lock.current=false;setBusy(false);}
 }
 async function run(){
  if(lock.current||!rows.length||!window.confirm('Import these products as unpublished drafts, including selected images and initial stock?'))return;
  lock.current=true;setBusy(true);setError('');
  try{
   for(const row of rows){
    if(results[row.row]?.state==='ready')continue;
    setResults(old=>({...old,[row.row]:{state:'working',message:'Saving draft'}}));
    const result=await importRow(row,api,message=>setResults(old=>({...old,[row.row]:{state:'working',message}})));
    setResults(old=>({...old,[row.row]:result}));
    // An uncertain result might have committed. Stop and let the vendor reconcile/retry.
    if(result.state!=='ready'){setError('Import paused at row '+row.row+'. Previous drafts remain saved. Inspect the result before retrying.');break;}
   }
  }finally{lock.current=false;setBusy(false);}
 }

 return (
  <main className="max-w-6xl mx-auto space-y-5 pb-12">

   <header className="flex flex-wrap items-center justify-between gap-3">
    <div>
     <Link href="/vendoradmin/products"
      className="inline-flex items-center gap-2 text-xs text-slate-500 hover:text-purple-800 mb-3">
      <ArrowLeft size={15}/> Back to products
     </Link>
     <h1 className="text-xl font-bold text-slate-900">
      Bulk Product Upload
     </h1>
     <p className="text-xs text-slate-500 mt-1">
      Manage and import multiple products into your catalogue.
     </p>
    </div>

    <button type="button" onClick={download} disabled={busy}
     className="inline-flex items-center gap-2 rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs font-bold disabled:opacity-50">
     <Download size={16}/> Download CSV Template
    </button>
   </header>

   <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">

    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

     <label className="block min-w-0 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 p-5">
      <FileSpreadsheet className="text-purple-700 mb-3" size={26}/>
      <span className="block font-semibold text-sm text-slate-900">
       Product CSV
      </span>
      <span className="block text-xs text-slate-500 mt-1 mb-4">
       Upload up to 50 products per batch.
      </span>
      <input type="file" accept=".csv,text/csv"
       disabled={busy}
       onChange={e=>{setFile(e.target.files?.[0]??null);reset();}}
       className="block w-full min-w-0 text-xs text-slate-600 file:mr-3 file:border-0 file:rounded-lg file:bg-purple-100 file:px-3 file:py-2 file:text-purple-800 file:font-semibold"/>
     </label>

     <label className="block min-w-0 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 p-5">
      <ImagePlus className="text-purple-700 mb-3" size={26}/>
      <span className="block font-semibold text-sm text-slate-900">
       Product Images
      </span>
      <span className="block text-xs text-slate-500 mt-1 mb-4">
       JPEG, PNG or WebP. Maximum 3 MiB each.
      </span>
      <input type="file" multiple
       accept="image/jpeg,image/png,image/webp"
       disabled={busy}
       onChange={e=>{setImages(Array.from(e.target.files??[]));reset();}}
       className="block w-full min-w-0 text-xs text-slate-600 file:mr-3 file:border-0 file:rounded-lg file:bg-purple-100 file:px-3 file:py-2 file:text-purple-800 file:font-semibold"/>
      <span className="block text-xs mt-2 text-slate-500">
       {images.length} images selected
      </span>
     </label>

    </div>

    <div className="bg-purple-50 rounded-xl p-4 text-xs text-purple-900 space-y-2">
     <p>For linked options, use SKUs CPV-MAXX-01, CPV-MAXX-02 and titles Maxx / Black, Maxx / Brown. Use one product per option. Put shared photos after the first image on the lowest SKU. Each option needs approval and checkout terms.</p>
     <p>Match image filenames exactly with the CSV. Separate multiple filenames using |.</p>
     <p>Use an active category slug and enter weight in kg or g.</p>
     <p>The youtube_url column is optional. Only public videos from the official CriticPick YouTube channel are accepted during import.</p>
     <p>Imported products remain unpublished until administrator approval.</p>
    </div>

    <details className="rounded-xl border p-3 text-sm">
     <summary className="cursor-pointer font-semibold">
      Available category slugs
     </summary>
     <div className="max-h-48 overflow-auto mt-3 space-y-2 text-xs">
      {categories?.map(c=>(
       <p key={c.id} className="flex justify-between gap-3 border-b pb-2">
        <span>{c.name}</span>
        <code className="text-purple-800">{c.slug}</code>
       </p>
      ))??'Loading categories…'}
     </div>
    </details>

    <div className="flex justify-end">
     <button type="button" disabled={busy||!file||!categories}
      onClick={preview}
      className="inline-flex items-center gap-2 bg-purple-800 text-white rounded-xl px-5 py-3 text-xs font-semibold disabled:opacity-50">
      <UploadCloud size={16}/> Validate and Preview
     </button>
    </div>
   </section>

   {error&&(
    <div role="alert" className="flex gap-2 items-start bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">
     <AlertCircle size={18} className="shrink-0"/>
     {error}
    </div>
   )}

   {rows.length>0&&(
    <section className="bg-white border rounded-2xl overflow-hidden">
     <header className="flex justify-between flex-wrap gap-2 p-5 border-b">
      <div>
       <h2 className="font-bold text-slate-900">Product Preview</h2>
       <p className="text-xs text-slate-500 mt-1">
        {rows.length} validated products
       </p>
      </div>
      <span className="text-xs font-semibold text-purple-800 bg-purple-50 px-3 py-2 rounded-lg">
       {rows.filter(r=>results[r.row]?.state==='ready').length} / {rows.length} imported
      </span>
     </header>

     <div className="overflow-x-auto">
      <table className="w-full text-xs text-left">
       <thead className="bg-slate-50 text-slate-600">
        <tr>
         {['SKU','Product','Price','Stock','Images','Video','Result'].map(t=>(
          <th key={t} className="p-4 whitespace-nowrap">{t}</th>
         ))}
        </tr>
       </thead>
       <tbody>
        {rows.map(r=>(
         <tr key={r.row} className="border-t">
          <td className="p-4 text-slate-600">{r.sku}</td>
          <td className="p-4 font-semibold">{r.core.title}</td>
          <td className="p-4 whitespace-nowrap">PKR {r.core.price}</td>
          <td className="p-4">{r.stock}</td>
          <td className="p-4">{r.images.length}</td>
          <td className="p-4">
           {r.core.youtubeUrl?'Provided':'—'}
          </td>
          <td className="p-4">
           <span className={
            results[r.row]?.state==='ready'
             ? 'text-green-700'
             : results[r.row]?.state==='review'
              ? 'text-red-700'
              : 'text-slate-600'
           }>
            {results[r.row]?.message??'Ready to import'}
           </span>
           {results[r.row]?.productId&&(
            <Link className="block mt-2 text-purple-800 underline"
             href={'/vendoradmin/products/edit/'+results[r.row].productId}>
             Open draft
            </Link>
           )}
          </td>
         </tr>
        ))}
       </tbody>
      </table>
     </div>

     <footer className="border-t p-5 flex flex-wrap items-center justify-between gap-4">
      <p className="text-xs text-slate-500 max-w-md">
       Keep this page open during upload. Resume using the same CSV
       and images. Existing stock will not be overwritten.
      </p>
      <button type="button"
       disabled={busy||rows.every(r=>results[r.row]?.state==='ready')}
       onClick={run}
       className="bg-purple-800 text-white rounded-xl px-5 py-3 text-xs font-semibold disabled:opacity-50">
       {busy?'Working…':'Import Drafts / Resume Batch'}
      </button>
     </footer>
    </section>
   )}

  </main>
 );
}
