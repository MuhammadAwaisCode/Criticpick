import {createClient} from '@/lib/supabase/server';
import {getAccount,getVendorStatus} from '@/lib/permissions.js';
import {isUuid} from '@/lib/vendor-catalogue-input';
import {MAX_IMAGE_BYTES,normalizeProductImage} from '@/lib/product-image-processing';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
const denied=()=>new Response(null,{status:404,headers});
export async function GET(request){
 try{
 const query=new URL(request.url).searchParams,productId=query.get('productId'),imageId=query.get('imageId');
 if(!isUuid(productId)||!isUuid(imageId))return denied();
 const db=await createClient(),account=await getAccount(db);
 if(!account||await getVendorStatus(db,account)!=='active')return denied();
 const p=await db.from('products').select('id').eq('id',productId).eq('vendor_id',account.id).eq('currency','PKR').eq('is_approved',false).maybeSingle();
 if(p.error||p.data?.id!==productId)return denied();
 const row=await db.from('product_images').select('id,storage_path').eq('id',imageId).eq('product_id',productId).eq('storage_bucket','product-image-drafts').maybeSingle();
 const path=row.data?.storage_path;
 if(row.error||row.data?.id!==imageId||typeof path!=='string')return denied();
 const parts=path.split('/');const match=/^([0-9a-f-]{36})\.(webp|png|jpg|jpeg)$/.exec(parts[2]||'');
 if(parts.length!==3||parts[0]!==account.id||parts[1]!==productId||!match||!isUuid(match[1]))return denied();
 const obj=await db.storage.from('product-image-drafts').download(path);
 if(obj.error||!obj.data||obj.data.size<1||obj.data.size>MAX_IMAGE_BYTES)return denied();
 const type={webp:'image/webp',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'}[match[2]];
 const bytes=await normalizeProductImage(Buffer.from(await obj.data.arrayBuffer()),type);
 return new Response(bytes,{status:200,headers:{...headers,'Content-Type':'image/webp'}});
 }catch{return denied();}
}
