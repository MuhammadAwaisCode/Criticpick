export const isPublicUuid = value => typeof value==='string' && value.length===36 && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
export function publicImageUrl(productId,imageId){
 return isPublicUuid(productId)&&isPublicUuid(imageId)?`/api/catalogue/product-image?productId=${productId}&imageId=${imageId}`:null;
}
export function normalizePublicProduct(row){
 if(!row||!isPublicUuid(row.id)||typeof row.name!=='string'||!row.name.trim()||row.currency!=='PKR'||typeof row.in_stock!=='boolean'||!['number','string'].includes(typeof row.price)||!String(row.price).trim()||!Array.isArray(row.image_ids)||row.image_ids.length<1||row.image_ids.length>10||!row.image_ids.every(isPublicUuid)||new Set(row.image_ids).size!==row.image_ids.length)return null;
 const price=Number(row.price);if(!Number.isFinite(price)||price<0.01||price>99999999.99)return null;
 const images=row.image_ids.map(id=>publicImageUrl(row.id,id));
 return {id:row.id,name:row.name,category:typeof row.category==='string'?row.category:'',currency:'PKR',price,image:images[0],images,description:typeof row.description==='string'?row.description:'',inStock:row.in_stock,status:row.in_stock?'In Stock':'Out of Stock',statusColor:row.in_stock?'text-green-600':'text-red-500'};
}
export function normalizePublicPage(data){
 if(!Array.isArray(data)||data.length>49)throw new Error('Invalid catalogue response');
 const rows=data.map(normalizePublicProduct);
 if(rows.some(r=>!r)||new Set(rows.map(r=>r.id)).size!==rows.length)throw new Error('Invalid catalogue records');
 return {products:rows.slice(0,48),next:rows.length===49?rows[47].id:null};
}
