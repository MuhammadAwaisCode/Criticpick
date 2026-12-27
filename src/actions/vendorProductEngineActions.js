
'use server';

import {createClient} from '@/lib/supabase/server';
import {getAccount,getVendorStatus} from '@/lib/permissions.js';
import {draftInput,isUuid} from '@/lib/vendor-catalogue-input';
import {parseYoutubeVideoId,isYoutubeVideoId} from '@/lib/product-video.mjs';
import {verifyAndRegisterProductVideo} from '@/lib/verified-product-video';

const fail=(error,rejected=false)=>({
  success:false,error,rejected
});

function optionalNumber(value,places,max){
  if(value===''||value===null)return null;

  const pattern=new RegExp(
    '^[0-9]+([.][0-9]{1,'+places+'})?$'
  );

  if(
    typeof value!=='string'||
    !pattern.test(value.trim())||
    !Number.isFinite(Number(value))||
    Number(value)<=0||
    Number(value)>max
  ){
    throw Error('Invalid price, weight or dimension.');
  }

  return Number(value);
}

export async function saveCompleteProduct(input){
  let params;
  let videoId=null;
  let useVideoSave=false;

  try{
    const core=draftInput(input);

    if(input.youtubeUrl!==undefined){
      if(typeof input.youtubeUrl!=='string'||
         input.youtubeUrl.length>500){
        throw Error('Invalid YouTube URL.');
      }

      if(input.youtubeUrl.trim()){
        videoId=parseYoutubeVideoId(input.youtubeUrl);

        if(!videoId){
          throw Error('Enter a valid CriticPick YouTube video URL.');
        }
      }

      useVideoSave=Boolean(videoId||core.p_product_id);
    }

    if(
      !isUuid(input.requestId)||
      !Number.isSafeInteger(input.revision)||
      input.revision<0||
      !Array.isArray(input.tags)||
      input.tags.length>30||
      typeof input.metaKeywords!=='string'||
      input.metaKeywords.length>2000||
      typeof input.crossBorder!=='boolean'
    ){
      throw Error('Invalid product details.');
    }

    const tags=input.tags.map(tag=>{
      if(
        typeof tag!=='string'||
        !tag.trim()||
        tag.trim().length>60
      ){
        throw Error('Invalid product tag.');
      }

      return tag.trim();
    });

    if(
      new Set(tags.map(t=>t.toLowerCase())).size
      !==tags.length
    ){
      throw Error('Duplicate product tags.');
    }

    const comparePrice=optionalNumber(
      input.comparePrice,2,99999999.99
    );

    if(
      comparePrice!==null&&
      comparePrice<core.p_price
    ){
      throw Error(
        'Compare price cannot be below selling price.'
      );
    }

    const weight=optionalNumber(
      input.weight,4,100000
    );

    if(
      weight!==null&&
      !['kg','g','lb','oz'].includes(input.weightUnit)
    ){
      throw Error('Invalid weight unit.');
    }

    params={
      ...core,
      p_request_id:input.requestId,
      p_expected_revision:input.revision,
      p_compare_price:comparePrice,
      p_tags:tags,
      p_meta_keywords:input.metaKeywords.trim(),
      p_cross_border_requested:input.crossBorder,
      p_weight:weight,
      p_weight_unit:weight===null
        ?null:input.weightUnit,
      p_length_cm:optionalNumber(
        input.dimLength,3,100000
      ),
      p_width_cm:optionalNumber(
        input.dimWidth,3,100000
      ),
      p_height_cm:optionalNumber(
        input.dimHeight,3,100000
      )
    };

  }catch(error){
    return fail(error.message,true);
  }

  try{
    const db=await createClient();
    const account=await getAccount(db);

    if(
      !account||
      await getVendorStatus(db,account)!=='active'
    ){
      return fail(
        'Approved vendor account required.',true
      );
    }

    if(videoId){
      const verification=await verifyAndRegisterProductVideo(videoId);

      if(!verification.ok){
        return fail(verification.message,verification.rejected);
      }
    }

    const {data,error}=await db.rpc(
      useVideoSave
        ?'cp_save_complete_product_v2'
        :'cp_save_complete_product',
      useVideoSave
        ?{...params,p_youtube_video_id:videoId}
        :params
    );

    if(error){
      const rejected=[
        'P0001','40001','42501',
        '23505','23514','23502',
        '23503','22003','22023','22P02'
      ].includes(error.code);

      return fail(
        error.code==='40001'
          ?'Product changed. Reopen before saving.'
          :rejected
            ?'Save rejected. Check product details and SKU.'
            :'Save not confirmed. Retry the same request.',
        rejected
      );
    }

    if(
      !isUuid(data?.product_id)||
      data.vendor_id!==account.id||
      data.currency!=='PKR'||
      data.status!=='draft'||
      data.is_approved!==false||
      data.revision!==input.revision+1||
      typeof data.replayed!=='boolean'||
      (
        params.p_product_id&&
        data.product_id!==params.p_product_id
      )
    ){
      return fail(
        'Save response not verified. Retry the same request.'
      );
    }

    if(data.replayed){
      const current=await db.rpc(
        'cp_get_complete_product',
        {p_product_id:data.product_id}
      );

      if(
        current.error||
        current.data?.product?.id!==data.product_id||
        current.data?.revision!==data.revision||
        (useVideoSave&&current.data?.youtube_video_id!==videoId)
      ){
        return fail(
          'Product may already be saved. Check your product list.'
        );
      }
    }

    return {
      success:true,
      productId:data.product_id,
      revision:data.revision
    };

  }catch{
    return fail(
      'Save not confirmed. Retry the same request.'
    );
  }
}

export async function getCompleteProduct(productId){
  try{
    if(!isUuid(productId)){
      return fail('Invalid product.');
    }

    const db=await createClient();
    const account=await getAccount(db);

    if(
      !account||
      await getVendorStatus(db,account)!=='active'
    ){
      return fail('Product access denied.');
    }

    const {data,error}=await db.rpc(
      'cp_get_complete_product',
      {p_product_id:productId}
    );

    if(
      error||
      data?.product?.id!==productId||
      data.product.currency!=='PKR'||
      data.product.is_approved!==false||
      (data.youtube_video_id!==null&&
       !isYoutubeVideoId(data.youtube_video_id))||
      !Number.isSafeInteger(data.revision)||
      data.revision<0||
      (data.revision===0&&data.details!==null)||
      (
        data.revision>0&&(
          data.details?.product_id!==productId||
          data.details?.revision!==data.revision||
          !Array.isArray(data.details?.tags)
        )
      )
    ){
      return fail(
        'Product details could not be verified.'
      );
    }

    return {
      success:true,
      product:data.product,
      details:data.details,
      youtubeVideoId:data.youtube_video_id,
      revision:data.revision
    };

  }catch{
    return fail('Product loading failed.');
  }
}
