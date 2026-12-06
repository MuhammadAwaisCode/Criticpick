// Server-side composition of the existing carrier readers. Only a verified
// database shipment may supply carrier identity, amount and tracking number.
import {isUuid} from './postex-booking-plans.mjs';
import {createPostexShipmentTracker} from './postex-shipment-tracking.mjs';
import {createPostexCodObserver} from './postex-cod-observation.mjs';
import {createPostexAirwayBillReader} from './postex-airway-bill.mjs';
const states=new Set(['booked','picked_up','in_transit','out_for_delivery','delivered','delivery_failed','return_in_transit','returned']);
const unavailable=()=>({state:'unavailable'});
const readers={tracking:createPostexShipmentTracker,cod:createPostexCodObserver,label:createPostexAirwayBillReader};
export function verifiedShipment(data,requestId){
 if(!isUuid(requestId)||data?.requestId!==requestId||!isUuid(data.id)||data.providerCode!=='POSTEX'||data.identityMatched!==true||data.currency!=='PKR'||data.reference!==`CP-${requestId.replaceAll('-','')}`||typeof data.trackingNumber!=='string'||!/^[A-Za-z0-9][A-Za-z0-9-]{0,149}$/.test(data.trackingNumber)||!Number.isSafeInteger(data.totalMinor)||data.totalMinor<=0||!states.has(data.status))return null;
 const {id,providerCode,identityMatched,currency,reference,trackingNumber,totalMinor,status}=data;
 return {id,providerCode,identityMatched,currency,reference,trackingNumber,totalMinor,status};
}
export async function readPostexShipment(db,requestId,operation,{enabled,token,fetchImpl}={}){
 if(enabled!==true||!isUuid(requestId)||!Object.hasOwn(readers,operation)||typeof token!=='string'||!token||token.length>4096||/[^\x21-\x7e]/.test(token)||typeof fetchImpl!=='function')return unavailable();
 try{
  const auth=await db.rpc('is_superadmin');
  if(auth.error||auth.data!==true)return unavailable();
  const response=await db.rpc('cp_admin_postex_verified_shipment',{p_request:requestId});
  const shipment=!response.error&&verifiedShipment(response.data,requestId);
  if(!shipment)return unavailable();
  const read=readers[operation]({token,fetchImpl,resolveAuthorizedShipment:async id=>id===shipment.id?shipment:null});
  const result=await read(shipment.id);
  return {state:'ok',result};
 }catch{return unavailable();}
}
