import { isActiveCustomer } from '../../lib/permissions-core.js';
import { isPublicUuid } from '../../lib/public-catalogue-data.js';
import { checkoutEnabled } from './checkout.js';
const fail = error => ({success:false,error});
const unavailable = () => fail('Customer operations are not enabled in this environment.');
const unconfirmed = () => fail('Operation not confirmed. Refresh before retrying.');
const allowed = (account,env) => checkoutEnabled(env) && isActiveCustomer(account) && isPublicUuid(account.id);
const fields = {name:120,street:300,city:100,state:100,postal:20,phone:30};
export function normalizeAddress(input) {
 if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length!==Object.keys(fields).length) return null;
 const result={};
 for(const [key,max] of Object.entries(fields)) {
  const value=input[key];
  if(!Object.hasOwn(input,key)||typeof value!=='string'||value.length>max||/[\u0000-\u001f\u007f]/.test(value))return null;
  result[key]=value.trim();
 }
 if(!result.name||!result.street||!result.city||!/^\+?[0-9 ()-]{7,30}$/.test(result.phone)||result.phone.replace(/\D/g,'').length<7||result.phone.replace(/\D/g,'').length>15)return null;
 return {...result,country_label:'Pakistan'};
}
function receiptAddress(row,account,id,patch) {
 if(!row||row.user_id!==account.id||!isPublicUuid(row.id)||(id!==null&&row.id!==id)||typeof row.is_default!=='boolean')return null;
 if(patch&&!Object.entries(patch).every(([k,v])=>row[k]===v))return null;
 const {name,street,city,state,postal,phone,country_label,is_default}=row;
 if(country_label!=='Pakistan'||!normalizeAddress({name,street,city,state,postal,phone}))return null;
 return {id:row.id,name,street,city,state,postal,phone,country_label,is_default};
}
export async function saveAddress(db,account,id,input,env) {
 if(!allowed(account,env))return unavailable();
 const patch=normalizeAddress(input);
 if(!patch||(id!==null&&!isPublicUuid(id)))return fail('Invalid address.');
 try {
  const {data,error}=await db.rpc('cp_customer_address_save_v1',{p_address_id:id,p_address:patch});
  const row=!error&&receiptAddress(data,account,id,patch);
  return row?{success:true,row}:unconfirmed();
 }catch{return unconfirmed();}
}
export async function defaultAddress(db,account,id,env) {
 if(!allowed(account,env))return unavailable();
 if(!isPublicUuid(id))return fail('Invalid address.');
 try {
  const {data,error}=await db.rpc('cp_customer_address_default_v1',{p_address_id:id});
  const row=!error&&receiptAddress(data,account,id,null);
  return row?.is_default?{success:true,row}:unconfirmed();
 }catch{return unconfirmed();}
}
export async function saveWishlist(db,account,id,env) {
 if(!allowed(account,env))return unavailable();
 if(!isPublicUuid(id))return fail('Invalid product.');
 try {
  const {data,error}=await db.rpc('cp_customer_wishlist_add_v1',{p_product_id:id});
  return !error&&data?.user_id===account.id&&data.product_id===id&&isPublicUuid(data.id)?{success:true}:unconfirmed();
 }catch{return unconfirmed();}
}
export async function requestCancellation(db,account,id,reason,env) {
 if(!allowed(account,env))return unavailable();
 if(!isPublicUuid(id)||typeof reason!=='string'||reason.length>500||reason.trim().length<10||/[\u0000-\u001f\u007f]/.test(reason))return fail('Enter a valid cancellation reason.');
 try {
  const {data,error}=await db.rpc('cp_customer_cancel_request_v1',{p_order_id:id,p_reason:reason.trim()});
  return !error&&data?.user_id===account.id&&data.order_id===id&&isPublicUuid(data.id)&&data.status==='requested'?{success:true,requestId:data.id}:unconfirmed();
 }catch{return unconfirmed();}
}
