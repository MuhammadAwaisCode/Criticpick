'use client';
import {useState,useEffect,useRef} from 'react';
import Link from 'next/link';
import {Plus,Search,Package,Pencil} from 'lucide-react';
import {listVendorProducts} from '@/actions/vendorOperationsActions';
export default function ProductsListPage(){
 const [rows,setRows]=useState(null),[search,setSearch]=useState(''),[term,setTerm]=useState(''),[next,setNext]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
 const lock=useRef(true), generation=useRef(0);
 async function load(cursor=null,query=''){
  if(lock.current)return; lock.current=true; const g=++generation.current; setBusy(true);setError('');
  try{const r=await listVendorProducts(cursor,query); if(g!==generation.current)return;
   if(!r.success){setRows(null);setNext(null);setError(r.error);return;}setRows(r.products);setNext(r.next);setTerm(query);
  }catch{if(g===generation.current){setRows(null);setNext(null);setError('Could not load products. Please retry.');}}finally{if(g===generation.current){lock.current=false;setBusy(false);}}
 }
 useEffect(()=>{
  lock.current=true;
  const g=++generation.current;

  async function initialize(){
   try{
    const r=await listVendorProducts(null,'');
    if(g!==generation.current)return;

    if(!r.success){
     setRows(null);
     setNext(null);
     setError(r.error);
     return;
    }

    setRows(r.products);
    setNext(r.next);
    setTerm('');
   }catch{
    if(g===generation.current){
     setRows(null);
     setNext(null);
     setError('Could not load products. Please retry.');
    }
   }finally{
    if(g===generation.current){
     lock.current=false;
     setBusy(false);
    }
   }
  }

  initialize();

  return()=>{
   generation.current += 1;
   lock.current=false;
  };
 },[]);
 return <div className="max-w-6xl mx-auto space-y-6 pb-12"><header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-xl font-bold text-slate-900">Products Listing</h1><p className="text-xs text-slate-500">Manage your store catalogue</p></div><Link href="/vendoradmin/products/bulk" className="border rounded-xl px-4 py-2.5 text-xs font-bold">Bulk Upload</Link><Link href="/vendoradmin/products/add" className="bg-slate-900 text-white px-4 py-2.5 rounded-xl text-xs font-bold flex gap-2 items-center"><Plus size={16}/> Add New Product</Link></header>
 <form onSubmit={e=>{e.preventDefault();load(null,search);}} className="flex gap-2 bg-white border rounded-2xl p-3"><label className="flex-1 flex gap-2 items-center"><Search size={16}/><input aria-label="Search by title" value={search} maxLength={100} onChange={e=>setSearch(e.target.value)} className="w-full border rounded-xl p-2 text-sm" placeholder="Search by title"/></label><button disabled={busy} className="border rounded-xl px-3 text-xs">Search / refresh</button></form>
 {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}{busy&&<p role="status" className="text-sm">Loading products…</p>}
 {rows&&<div className="bg-white border rounded-2xl overflow-x-auto">{rows.length===0?<div className="p-12 text-center text-slate-500"><Package className="mx-auto mb-2"/>No products {term?'match your search':'in your catalogue yet'}.</div>:<table className="w-full text-xs text-left"><thead className="bg-slate-50"><tr>{['Product','Category','Price','Listing','Action'].map(t=><th className="p-4" key={t}>{t}</th>)}</tr></thead><tbody>{rows.map(p=><tr className="border-t" key={p.id}><td className="p-4 font-semibold">{p.title}<div className="text-slate-500 font-normal">{p.sku}</div></td><td className="p-4">{p.category||'—'}</td><td className="p-4">{p.price==null||!Number.isFinite(Number(p.price))?'—':`PKR ${Number(p.price).toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2})}`}</td><td className="p-4">{p.is_approved===true?'Approved':p.is_approved===false?'Draft':'Not approved'}</td><td className="p-4"><Link className="inline-flex gap-1 items-center border rounded-lg p-2" href={`/vendoradmin/products/edit/${p.id}`}><Pencil size={14}/>{p.is_approved===false?'Edit':'View'}</Link></td></tr>)}</tbody></table>}</div>}
 <div className="flex gap-2"><button disabled={busy} onClick={()=>load(null,term)} className="border rounded-lg px-3 py-2 text-xs">First page</button>{next&&<button disabled={busy} onClick={()=>load(next,term)} className="border rounded-lg px-3 py-2 text-xs">Next page</button>}</div></div>;
}
