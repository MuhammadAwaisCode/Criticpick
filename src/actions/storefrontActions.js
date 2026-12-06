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
 try{const {data,error}=await publicCatalogueClient().rpc('cp_public_storefront',{p_product_id:id,p_after:null});
 if(error||!Array.isArray(data)||data.length>1)return fail();
 if(!data.length)return {success:true,product:null};
 const product=normalizePublicProduct(data[0]);return product?.id===id?{success:true,product}:fail();}catch{return fail();}
}
