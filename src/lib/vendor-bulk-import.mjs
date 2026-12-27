import {familyError} from './product-family.mjs';
import {parseYoutubeVideoId} from './product-video.mjs';
const LEGACY_HEADERS=['title','sku','slug','category_slug','description','price','compare_price','weight','weight_unit','stock','low_stock_threshold','image_files'];
const HEADERS=[...LEGACY_HEADERS,'youtube_url'];
const MAX_ROWS=50;
export const templateCsv=HEADERS.join(',')+'\n';
const fail=message=>{throw new Error(message);};
const slug=v=>/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)&&v.length<=100;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const money=v=>/^\d{1,8}(?:\.\d{1,2})?$/.test(v)&&Number(v)>0&&Number(v)<=99999999.99;
const weight=v=>/^\d{1,6}(?:\.\d{1,4})?$/.test(v)&&Number(v)>0&&Number(v)<=100000;
const qty=v=>/^\d{1,10}$/.test(v)&&Number(v)<=2147483647;
const clean=(v,max,required=true)=>typeof v==='string'&&v.length<=max&&(!required||v.length>0)&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v);

// RFC-style CSV parsing, including quoted multiline descriptions and escaped quotes.
export function parseCsv(text){
 if(typeof text!=='string'||text.length>2*1024*1024)fail('CSV exceeds 2 MiB.');
 text=text.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').replace(/\r/g,'\n');
 const records=[];let row=[],cell='',quoted=false,closed=false;
 const push=()=>{row.push(cell);cell='';closed=false;};
 const line=()=>{push();if(row.some(x=>x.trim()))records.push(row);row=[];if(records.length>MAX_ROWS+1)fail('Use at most 50 products per CSV.');};
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(quoted){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=ch;continue;}
  if(closed&&ch!==','&&ch!=='\n')fail('Unexpected text after a quoted CSV field.');
  if(ch==='"'){if(cell||closed)fail('Invalid quote in CSV.');quoted=true;}
  else if(ch===',')push();
  else if(ch==='\n')line();
  else cell+=ch;
 }
 if(quoted)fail('Unclosed quoted CSV field.');
 if(cell||row.length||closed)line();
 if(records.length<2)fail('Add at least one product row below the header.');
 const h=records.shift().map(x=>x.trim());
 if(
    ![LEGACY_HEADERS.length,HEADERS.length].includes(h.length)||
    new Set(h).size!==h.length||
    LEGACY_HEADERS.some(x=>!h.includes(x))||
    h.some(x=>!HEADERS.includes(x))
 )fail('Use the provided CSV template headers.');
 return records.map((r,i)=>{
  if(r.length!==h.length)fail('Row '+(i+2)+': incorrect number of columns.');
  return Object.fromEntries(h.map((key,j)=>[key,r[j].trim()]));
 });
}
export function prepareRows(csv,categories,files){
 if(!Array.isArray(categories)||!categories.length)fail('Active categories are unavailable.');
 const byName=new Map();
 for(const file of files){
  if(byName.has(file.name))fail('Duplicate selected image filename: '+file.name);
  byName.set(file.name,file);
 }
 const skus=new Set(),slugs=new Set();
 return parseCsv(csv).map((r,i)=>{
  const row=i+2;const bad=message=>fail('Row '+row+': '+message);
  if(!clean(r.title,255)||!clean(r.sku,100)||/[\r\n\t]/.test(r.title+r.sku)||!slug(r.slug)||!slug(r.category_slug)||!clean(r.description,20000,false))bad('Invalid title, SKU, slug, category or description.');
  if(familyError(r.sku,r.title))bad(familyError(r.sku,r.title));
  if(skus.has(r.sku.toLowerCase())||slugs.has(r.slug))bad('Duplicate SKU or slug in this batch.');
  skus.add(r.sku.toLowerCase());slugs.add(r.slug);
  const matches=categories.filter(c=>c.slug===r.category_slug&&uuid(c.id));
  if(matches.length!==1)bad('Category slug must match exactly one active category.');
  if(!money(r.price)||(r.compare_price!==''&&(!money(r.compare_price)||Number(r.compare_price)<Number(r.price))))bad('Invalid PKR price or compare price.');
  if(!weight(r.weight)||!['kg','g'].includes(r.weight_unit))bad('Enter actual product weight in kg or g.');
  if(!qty(r.stock)||!qty(r.low_stock_threshold))bad('Stock and threshold must be nonnegative whole numbers.');
  let youtubeUrl='';

  if(r.youtube_url){
   const id=parseYoutubeVideoId(r.youtube_url);

   if(!id)bad('Invalid YouTube video URL.');

   youtubeUrl='https://www.youtube.com/watch?v='+id;
  }

  const names=r.image_files.split('|').map(s=>s.trim());
  if(names.length<1||names.length>10||new Set(names).size!==names.length||names.some(n=>!n||/[\\/\r\n]/.test(n)))bad('Select 1–10 exact image filenames separated by |.');
  const images=names.map(name=>{
   const file=byName.get(name);
   if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<=0||file.size>3*1024*1024)bad('Missing or invalid image: '+name+' (JPEG, PNG, WebP; max 3 MiB).');
   return file;
  });
  return {row,sku:r.sku,stock:Number(r.stock),threshold:Number(r.low_stock_threshold),images,core:{
   productId:null,revision:0,title:r.title,categoryId:matches[0].id,description:r.description,price:r.price,sku:r.sku,slug:r.slug,
   comparePrice:r.compare_price,tags:[],metaKeywords:'',crossBorder:false,weight:r.weight,weightUnit:r.weight_unit,
   dimLength:'',dimWidth:'',dimHeight:'',
   ...(youtubeUrl?{youtubeUrl}:{})
  }};
 });
}
export async function stableUuid(value,cryptoImpl=globalThis.crypto){
 const bytes=new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',new TextEncoder().encode(value))).slice(0,16);
 bytes[6]=(bytes[6]&15)|0x80; bytes[8]=(bytes[8]&63)|0x80;
 const h=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}
// Use the existing server actions. Never replace existing inventory or images.
// Same normalized core -> same request identifier, even after refresh.
export async function importRow(row,api,report=()=>{}){
 let productId=null;
 const blocked=message=>({state:'review',productId,message});
 try{
  const requestId=await stableUuid('criticpick-bulk-core-v1:'+JSON.stringify(row.core));
  const saved=await api.save({...row.core,requestId});
  if(saved?.success!==true||!uuid(saved.productId)||saved.revision!==1)return blocked(saved?.error||'Draft not confirmed. Retry the same unchanged CSV or inspect products.');
  productId=saved.productId;
  report('Draft saved; registering images');
  for(let i=0;i<row.images.length;i++){
   const imageId=await stableUuid('criticpick-bulk-image-v1:'+productId+':'+i);
   const result=await api.image(productId,imageId,i,row.images[i]);
   if(result?.success!==true||!uuid(result.imageId)||typeof result.isMain!=='boolean'||(i===0&&result.isMain!==true))return blocked(result?.error||'Image registration not confirmed. Retry same files or inspect draft.');
  }
  report('Images confirmed; checking inventory');
  const current=await api.inventory(productId);
  if(current?.success!==true||!current.inventory)return blocked(current?.error||'Inventory unavailable.');
  const inv=current.inventory;
  if(inv.inventory_exists===true){
   if(inv.stock!==row.stock||inv.low_stock_threshold!==row.threshold||inv.reserved_quantity!==0)return blocked('Existing inventory differs. Review it manually; no stock was overwritten.');
  }else if(inv.inventory_exists===false){
   const updated=await api.stock(productId,inv,row.stock,row.threshold);
   if(updated?.success!==true||updated.inventory?.stock!==row.stock||updated.inventory?.low_stock_threshold!==row.threshold)return blocked(updated?.error||'Stock not confirmed. Inspect draft.');
  }else return blocked('Inventory snapshot invalid.');
  return {state:'ready',productId,message:'Draft, images and stock confirmed. Admin review required.'};
 }catch{return blocked('Operation not confirmed. Retry unchanged CSV and identical images, or inspect the saved draft.');}
}
