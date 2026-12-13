import {createHash} from 'node:crypto';
import {createClient} from '@/lib/supabase/server';
import {getAccount,getVendorStatus} from '@/lib/permissions.js';
import {isUuid} from '@/lib/vendor-catalogue-input';
import {getProductMediaWriter} from '@/lib/product-media-writer.mjs';

import {
  MAX_IMAGE_BYTES,
  supportedImageType,
  readImageBody,
  normalizeProductImage
} from '@/lib/product-image-processing';

export const runtime='nodejs';

const bucket='product-image-drafts';

const reply=(status,body)=>Response.json(body,{
  status,
  headers:{'Cache-Control':'no-store'}
});

const fail=(status,error)=>reply(status,{
  success:false,error
});

export async function POST(request){
  try{
    const url=new URL(request.url);

    const origin=
      process.env.PRODUCT_IMAGE_APP_ORIGIN||
      url.origin;

    if(request.headers.get('origin')!==origin){
      return fail(403,'Invalid request origin.');
    }

    const type=request.headers.get('content-type');

    const productId=url.searchParams.get('productId');
    const oldImageId=url.searchParams.get('oldImageId');
    const uploadId=url.searchParams.get('imageId');

    if(
      !supportedImageType(type)||
      !isUuid(productId)||
      !isUuid(oldImageId)||
      !isUuid(uploadId)
    ){
      return fail(400,'Invalid replacement request.');
    }

    const db=await createClient();
    const account=await getAccount(db);

    if(
      !account||
      await getVendorStatus(db,account)!=='active'
    ){
      return fail(403,'Approved vendor required.');
    }

    const product=productId.toLowerCase();
    const old=oldImageId.toLowerCase();
    const upload=uploadId.toLowerCase();

    const path=account.id.toLowerCase()+
      '/'+product+'/'+upload+'.webp';

    const permission=await db.rpc(
      'cp_draft_image_path_allowed',
      {p_path:path}
    );

    if(permission.error||permission.data!==true){
      return fail(403,'Editable product required.');
    }

    let bytes;

    try{
      bytes=await normalizeProductImage(
        await readImageBody(request),
        type
      );
    }catch{
      return fail(400,'Invalid replacement image.');
    }

    const params={
      p_product_id:product,
      p_old_image_id:old,
      p_upload_id:upload
    };

    const reservation=await db.rpc(
      'cp_reserve_image_replacement',
      params
    );

    if(
      reservation.error||
      reservation.data!==path
    ){
      return fail(
        409,
        'Replacement reservation not confirmed.'
      );
    }

    const existing=await db
      .from('product_images')
      .select('id,storage_path')
      .eq('product_id',product)
      .eq('storage_bucket',bucket)
      .eq('storage_path',path)
      .maybeSingle();

    if(existing.error){
      return fail(503,'Replacement state not confirmed.');
    }

    if(existing.data){

      // Previously completed request: verify the same bytes.

      const stored=await db.storage
        .from(bucket)
        .download(path);

      if(
        stored.error||
        !stored.data||
        stored.data.size!==bytes.length||
        !Buffer.from(
          await stored.data.arrayBuffer()
        ).equals(bytes)
      ){
        return fail(
          409,
          'Previously stored replacement differs.'
        );
      }

    }else{

      // Upload and validate before changing old metadata.

      const writer=await getProductMediaWriter();

      const storage=writer.storage.from(bucket);

      const saved=await storage.upload(path,bytes,{
        contentType:'image/webp',
        upsert:false,
        cacheControl:'3600'
      });

      if(!saved.error&&saved.data?.path!==path){
        return fail(503,'Upload not confirmed.');
      }

      const identity=await writer.rpc(
        'cp_media_writer_object_identity',
        {p_path:path}
      );

      if(identity.error||!identity.data){
        return fail(
          503,
          'Replacement identity not confirmed. Retry same image.'
        );
      }

      const stored=await storage.download(path);

      if(
        stored.error||
        !stored.data||
        stored.data.size>MAX_IMAGE_BYTES||
        !Buffer.from(
          await stored.data.arrayBuffer()
        ).equals(bytes)
      ){
        return fail(
          409,
          'Stored replacement differs. No overwrite performed.'
        );
      }

      const receipt=await writer.rpc(
        'cp_media_writer_record_validation',
        {
          p_path:path,
          p_identity:identity.data,
          p_sha256:createHash('sha256')
            .update(bytes)
            .digest('hex')
        }
      );

      if(receipt.error||receipt.data!==true){
        return fail(503,'Replacement validation not confirmed.');
      }
    }

    const result=await db.rpc(
      'cp_complete_image_replacement',
      params
    );

    const data=result.data;

    if(
      result.error||
      !isUuid(data?.image_id)||
      data.product_id!==product||
      data.old_image_id!==old||
      data.storage_path!==path||
      typeof data.is_main!=='boolean'||
      typeof data.replayed!=='boolean'||
      !Number.isInteger(data.sort_order)||
      data.sort_order<0||
      data.sort_order>9
    ){
      return fail(
        503,
        'Replacement not confirmed. Retry the same image.'
      );
    }

    return reply(200,{
      success:true,
      imageId:data.image_id,
      isMain:data.is_main,
      sortOrder:data.sort_order
    });

  }catch{
    return fail(
      503,
      'Replacement not confirmed. Retry the same image.'
    );
  }
}
