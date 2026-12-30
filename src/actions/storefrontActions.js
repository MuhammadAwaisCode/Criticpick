'use server';
import {publicCatalogueClient} from '@/lib/public-catalogue-client';
import {isPublicUuid,normalizePublicPage,normalizePublicProduct} from '@/lib/public-catalogue-data';
const fail=()=>({success:false,error:'Catalogue could not be loaded. Please retry.'});
export async function fetchPublicStorefront(after=null, category='All', query=''){
 if(typeof category!=='string'||!category.trim()||category.length>100)return fail();
 if(after!==null&&!isPublicUuid(after))return fail();
 if(typeof query!=='string'||query.length>120)return fail();
 try {
   const { data, error } = await publicCatalogueClient()
     .rpc('cp_public_catalogue_page_v2', {
       p_category: category,
       p_after: after,
       p_query: query.trim()
     });

   if (
     error ||
     !Array.isArray(data) ||
     data.some(row =>
       !row ||
       !Object.hasOwn(row, 'family_key') ||
       (row.family_key !== null && row.family_key !== row.id)
     )
   ) return fail();

   return { success: true, ...normalizePublicPage(data) };
 } catch {
   return fail();
 }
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
      .rpc('cp_public_official_storefront_v2');

    if (
      error ||
      !data ||
      !Array.isArray(data.products) ||
      data.products.length > 6 ||
      data.products.some(row =>
        !row ||
        !Object.hasOwn(row, 'family_key') ||
        (row.family_key !== null && row.family_key !== row.id)
      )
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
      ...normalizePublicPage(data.products)
    };
  } catch {
    return fail();
  }
}
