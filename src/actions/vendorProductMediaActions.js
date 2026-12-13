'use server';
import {createClient} from '@/lib/supabase/server';
import {getAccount,getVendorStatus} from '@/lib/permissions.js';
import {isUuid} from '@/lib/vendor-catalogue-input';
const fail=error=>({success:false,error});
async function ownedDraft(productId){
 if(!isUuid(productId))return null;
 const db=await createClient(),account=await getAccount(db);
 if(!account||await getVendorStatus(db,account)!=='active')return null;
 const {data,error}=await db.from('products').select('id').eq('id',productId).eq('vendor_id',account.id).eq('currency','PKR').eq('is_approved',false).maybeSingle();
 return !error&&data?.id===productId?db:null;
}
export async function listDraftMedia(productId){
 try{const db=await ownedDraft(productId);if(!db)return fail('Editable product not found.');
 const {data,error}=await db.from('product_images').select('id,is_main,sort_order').eq('product_id',productId).eq('storage_bucket','product-image-drafts').order('sort_order').order('id').limit(11);
 if(error||!Array.isArray(data)||data.length>10)return fail('Could not confirm image records.');
 return {success:true,images:data};}catch{return fail('Could not load images.');}
}
export async function changeDraftMedia(productId,imageId,operation){
 try{if(!isUuid(imageId)||!['primary','remove'].includes(operation))return fail('Invalid image action.');
 const db=await ownedDraft(productId);if(!db)return fail('Editable product not found.');
 const {data,error}=await db.rpc('cp_vendor_change_draft_image',{p_product_id:productId,p_image_id:imageId,p_operation:operation});
 return !error&&data?.product_id===productId&&data?.image_id===imageId&&data?.operation===operation?{success:true}:fail('Change not confirmed. Refresh before retrying.');}catch{return fail('Change not confirmed. Refresh before retrying.');}
}


export async function reorderDraftMedia(
  productId,
  expected,
  order
) {
  try {
    if (
      !isUuid(productId) ||
      !Array.isArray(expected) ||
      !Array.isArray(order) ||
      expected.length < 1 ||
      expected.length > 10 ||
      expected.length !== order.length ||
      !expected.every(isUuid) ||
      !order.every(isUuid) ||
      new Set(expected).size !== expected.length ||
      new Set(order).size !== order.length ||
      !order.every(id => expected.includes(id))
    ) {
      return fail('Invalid image ordering.');
    }

    const db = await ownedDraft(productId);

    if (!db) {
      return fail('Editable product not found.');
    }

    const {data,error} = await db.rpc(
      'cp_reorder_draft_images',
      {
        p_product_id: productId,
        p_expected: expected,
        p_order: order
      }
    );

    return !error && data === true
      ? {success:true}
      : fail('Ordering not confirmed. Refresh before retrying.');

  } catch {
    return fail('Image ordering could not be confirmed.');
  }
}
