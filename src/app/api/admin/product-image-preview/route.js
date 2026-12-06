import {createClient} from '@/lib/supabase/server';
import {isUuid} from '@/lib/vendor-catalogue-input';
import {MAX_IMAGE_BYTES,normalizeProductImage} from '@/lib/product-image-processing';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
const denied=()=>new Response(null,{status:404,headers});
export async function GET(request){
 try {
  const q=new URL(request.url).searchParams,productId=q.get('productId'),imageId=q.get('imageId');
  if(!isUuid(productId)||!isUuid(imageId))return denied();
  const db=await createClient();
  const {data,error}=await db.rpc('get_product_publication_readiness',{p_product_id:productId});
  if(error||data?.product_id!==productId)return denied();
  const image=data.snapshot?.images?.find(i=>i.image_id===imageId);
  const path=image?.storage_path,parts=typeof path==='string'?path.split('/'):[];
  if(image?.storage_bucket!=='product-image-drafts'||parts.length!==3||parts[0]!==data.snapshot.product.vendor_id||parts[1]!==productId||!/^[0-9a-f-]{36}\.webp$/.test(parts[2])||!isUuid(parts[2].slice(0,-5)))return denied();
  const obj=await db.storage.from('product-image-drafts').download(path);
  if(obj.error||!obj.data||obj.data.size<1||obj.data.size>MAX_IMAGE_BYTES)return denied();
  const bytes=await normalizeProductImage(Buffer.from(await obj.data.arrayBuffer()),'image/webp');
  return new Response(bytes,{status:200,headers:{...headers,'Content-Type':'image/webp'}});
 }catch{return denied();}
}
