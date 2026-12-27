'use server';
import {publicCatalogueClient} from '@/lib/public-catalogue-client';
import {isPublicUuid,normalizePublicPage,normalizePublicProduct} from '@/lib/public-catalogue-data';
const fail=()=>({success:false,error:'Catalogue could not be loaded. Please retry.'});
async function grouped(page){
 const ids=page.products.map(p=>p.id);
 if(!ids.length)return page;
 const {data,error}=await publicCatalogueClient().rpc('cp_public_family_keys_v1',{p_ids:ids});
 if(error||!data)return page;
 const seen=new Set();
 const products=[];
 for(const p of page.products){
   const key=isPublicUuid(data[p.id])?data[p.id]:p.id;
   if(seen.has(key))continue;
   seen.add(key);
   products.push({...p,familyKey:key});
 }
 return {...page,products};
}
export async function fetchPublicStorefront(after=null, category='All'){
 if(typeof category!=='string'||!category.trim()||category.length>100)return fail();
 if(after!==null&&!isPublicUuid(after))return fail();
 try{const {data,error}=category==='All'
   ? await publicCatalogueClient().rpc('cp_public_storefront',{p_product_id:null,p_after:after})
   : await publicCatalogueClient().rpc('cp_public_category_page_v1',{p_category:category,p_after:after});
 if(error)return fail();return {success:true,...await grouped(normalizePublicPage(data))};}catch{return fail();}
}
export async function fetchPublicProduct(id){
 if(!isPublicUuid(id))return {success:true,product:null};
 try{const {data,error}=await publicCatalogueClient().rpc('cp_public_product_detail_v1',{p_product_id:id});
 if(error||!Array.isArray(data)||data.length>1)return fail();
 if(!data.length)return {success:true,product:null};
 const product = normalizePublicProduct(data[0]);

 if (product?.id !== id) return fail();

 const family=await publicCatalogueClient().rpc('cp_public_family_v1',{p_id:id});
 const options=[];
 if(!family.error && Array.isArray(family.data) && family.data.length<=100){
   for(const row of family.data){
     const item=normalizePublicProduct(row);
     if(!item || typeof row.label!=='string'||typeof row.sku!=='string')return fail();
     options.push({...item,label:row.label,sku:row.sku});
   }
 }
 const seller = data[0].seller;

 if (seller !== null && (
   !seller ||
   typeof seller.name !== 'string' ||
   !seller.name.trim() ||
   (
     seller.slug !== null &&
     (
       typeof seller.slug !== 'string' ||
       seller.slug.length > 100 ||
       !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(seller.slug)
     )
   )
 )) return fail();

 return {
   success: true,
   product: {
     ...product,
     options: options.some(x=>x.id===id)?options:[],
     seller: seller === null ? null : {
       name: seller.name,
       slug: seller.slug
     }
   }
 };}catch{return fail();}
}


export async function fetchOfficialStorefront() {
  try {
    const { data, error } = await publicCatalogueClient()
      .rpc('cp_public_official_storefront');

    if (
      error ||
      !data ||
      !Array.isArray(data.products) ||
      data.products.length > 6
    ) return fail();

    const slug = data.slug;

    if (
      slug === null
        ? data.products.length !== 0
        : typeof slug !== 'string' ||
          slug.length > 100 ||
          !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)
    ) return fail();

    return {
      success: true,
      slug,
      ...await grouped(normalizePublicPage(data.products))
    };
  } catch {
    return fail();
  }
}
