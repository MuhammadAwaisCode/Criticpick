'use server';
import {publicCatalogueClient} from '@/lib/public-catalogue-client';
import {isPublicUuid,normalizePublicPage,normalizePublicProduct} from '@/lib/public-catalogue-data';
const fail=()=>({success:false,error:'Catalogue could not be loaded. Please retry.'});
export async function fetchPublicStorefront(after=null){
 if(after!==null&&!isPublicUuid(after))return fail();
 try{const {data,error}=await publicCatalogueClient().rpc('cp_public_storefront',{p_product_id:null,p_after:after});
 if(error)return fail();return {success:true,...normalizePublicPage(data)};}catch{return fail();}
}
export async function fetchPublicProduct(id){
 if(!isPublicUuid(id))return {success:true,product:null};
 try{const {data,error}=await publicCatalogueClient().rpc('cp_public_product_detail_v1',{p_product_id:id});
 if(error||!Array.isArray(data)||data.length>1)return fail();
 if(!data.length)return {success:true,product:null};
 const product = normalizePublicProduct(data[0]);

 if (product?.id !== id) return fail();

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
      ...normalizePublicPage(data.products)
    };
  } catch {
    return fail();
  }
}
