import Link from 'next/link';
import {notFound} from 'next/navigation';
import {publicCatalogueClient} from '@/lib/public-catalogue-client';
import {normalizePublicProduct,isPublicUuid} from '@/lib/public-catalogue-data';

export const dynamic='force-dynamic';
export default async function VendorStore({params,searchParams}){
 const slug=params.slug,after=searchParams.after??null;
 if(typeof slug!=='string'||slug.length>100||!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)||(after!==null&&!isPublicUuid(after)))notFound();
 const {data,error}=await publicCatalogueClient().rpc('cp_public_vendor_store_v1',{p_slug:slug,p_after:after});
 if(error)throw Error('The store could not be loaded.');
 if(!data)notFound();
 if(data.slug!==slug||typeof data.name!=='string'||!data.name.trim()||!Array.isArray(data.products)||data.products.length>25)throw Error('Store response unavailable.');
 const rows=data.products.map(normalizePublicProduct);
 if(rows.some((row,i)=>!row||(i>0&&row.id<=rows[i-1].id)||(after&&row.id<=after)))throw Error('Store catalogue unavailable.');
 return <section className="max-w-7xl mx-auto w-full px-5 py-8 space-y-6">
 <h1 className="text-3xl font-bold">{data.name}</h1>
 <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">{rows.slice(0,24).map(p=><Link key={p.id} href={'/products/'+p.id} className="rounded-xl border bg-white p-4">
 <img className="w-full h-48 object-contain" src={p.image} alt=""/><h2 className="mt-3 font-semibold">{p.name}</h2>
 <p>{new Intl.NumberFormat('en-PK',{style:'currency',currency:'PKR'}).format(p.price)}</p><p className="text-sm">{p.inStock?'In stock':'Out of stock'}</p></Link>)}</div>
 {rows.length===0&&<p>No further products.</p>}{rows.length===25&&<Link className="underline" href={'/store/'+slug+'?after='+rows[23].id}>Next page</Link>}
 </section>;
}
