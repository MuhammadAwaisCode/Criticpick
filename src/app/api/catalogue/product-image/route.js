import {createHash} from 'node:crypto';
import {publicCatalogueClient} from '@/lib/public-catalogue-client';
import {isPublicUuid} from '@/lib/public-catalogue-data';
import {storefrontMarket} from '@/lib/storefront-market.mjs';
import {regionalRows} from '@/lib/regional-catalogue.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
const denied=()=>new Response(null,{status:404,headers});
export async function GET(request){
 try{
 const q=new URL(request.url).searchParams,productId=q.get('productId'),imageId=q.get('imageId');
 if(!isPublicUuid(productId)||!isPublicUuid(imageId))return denied();
 const db=publicCatalogueClient();
 const market=storefrontMarket(request.headers.get('host'),process.env.STOREFRONT_MARKET_DOMAINS);
 if(!market)return denied();
 if(market!=='PK'){
  const regional=await db.rpc('cp_regional_catalogue_v1',{p_market:market,p_product:productId,p_after:null});
  if(regional.error||!regionalRows(regional.data,market,{product:productId})[0]?.image_ids.includes(imageId))return denied();
 }
 const {data,error}=await db.rpc('cp_public_storefront_image',{p_product_id:productId,p_image_id:imageId});
 const parts=typeof data?.path==='string'?data.path.split('/'):[];
 if(error||parts.length!==3||!isPublicUuid(parts[0])||parts[1]!==productId||!parts[2].endsWith('.webp')||!isPublicUuid(parts[2].slice(0,-5))||typeof data.sha256!=='string'||!/^[0-9a-f]{64}$/.test(data.sha256))return denied();
 const obj=await db.storage.from('product-image-drafts').download(data.path);
 if(obj.error||!obj.data||obj.data.size<1||obj.data.size>3145728)return denied();
 const bytes=Buffer.from(await obj.data.arrayBuffer());
 if(createHash('sha256').update(bytes).digest('hex')!==data.sha256||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP')return denied();
 return new Response(bytes,{status:200,headers:{...headers,'Content-Type':'image/webp'}});
 }catch{return denied();}
}
