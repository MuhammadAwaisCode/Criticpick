// Server-side only. Authorization adapter must use the current actor and a
// persisted, verified shipment. Never accept its fields from a browser.
const endpoint='https://api.postex.pk/services/integration/api/order/v1/track-order/';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reference=/^CP-[0-9a-f]{32}$/;
const tracking=/^[A-Za-z0-9][A-Za-z0-9-]{0,149}$/;
const limit=256*1024;
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const valid=(x,re)=>typeof x==='string'&&re.test(x);
const failed=()=>new Error('POSTEX_TRACKING_UNAVAILABLE');
const discard=async response=>{try {await response.body?.cancel();} catch { /* no raw errors */ }};
// Explicit, conservative candidate mapping only. No financial inference.
const mapped=new Map([
 ['Booked','booked'],['Picked By PostEx','picked_up'],['PostEx WareHouse','in_transit'],
 ['Out For Delivery','out_for_delivery'],['Delivered','delivered'],
 ['Out For Return','return_in_transit'],['Returned','returned']
]);
const review=new Set(['Unbooked','Un-Assigned By Me','Expired','Delivery Under Review','Attempted','Auth','Void','Account Auth','Account Void','Customer Requested','Return Requested','At PostEx','En-Route to {14} warehouse']);
const states=new Set(['pending','booked','picked_up','in_transit','out_for_delivery','delivered','delivery_failed','return_in_transit','returned','cancelled']);
const forward=new Map([
 ['booked',new Set(['picked_up','in_transit','out_for_delivery','delivered','return_in_transit','returned'])],
 ['picked_up',new Set(['in_transit','out_for_delivery','delivered','return_in_transit','returned'])],
 ['in_transit',new Set(['out_for_delivery','delivered','return_in_transit','returned'])],
 ['out_for_delivery',new Set(['delivered','return_in_transit','returned'])],
 ['delivery_failed',new Set(['return_in_transit','returned'])],
 ['return_in_transit',new Set(['returned'])]
]);
const minor=x=>{
 if(typeof x!=='string'&&typeof x!=='number')return null;
 const s=String(x);if(!/^\d{1,13}(?:\.\d{1,2})?$/.test(s))return null;
 const [a,b='']=s.split('.');return BigInt(a)*100n+BigInt(b.padEnd(2,'0'));
};
export function createPostexShipmentTracker({token,fetchImpl,resolveAuthorizedShipment}={}) {
 if(typeof token!=='string'||!token||token.length>4096||/[^\x21-\x7e]/.test(token)||typeof fetchImpl!=='function'||typeof resolveAuthorizedShipment!=='function')throw failed();
 return async function read(shipmentId){
  if(!valid(shipmentId,uuid))throw failed();
  try{
   const s=await resolveAuthorizedShipment(shipmentId);
   if(s?.id!==shipmentId||s.providerCode!=='POSTEX'||s.identityMatched!==true||s.currency!=='PKR'||!valid(s.trackingNumber,tracking)||!valid(s.reference,reference)||!Number.isSafeInteger(s.totalMinor)||s.totalMinor<=0||!states.has(s.status)||s.status==='pending'||s.status==='cancelled')throw failed();
   const response=await fetchImpl(endpoint+encodeURIComponent(s.trackingNumber),{method:'GET',headers:{token,Accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
   if(response.status!==200||response.redirected||!/^application\/json(?:\s*;|\s*$)/i.test(response.headers.get('content-type')??'')){await discard(response);throw failed();}
   const length=response.headers.get('content-length');
   if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit)){await discard(response);throw failed();}
   const reader=response.body?.getReader();if(!reader)throw failed();
   const chunks=[];let size=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw failed();}chunks.push(value);}}finally{reader.releaseLock();}
   const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength;}
   const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   const d=data?.dist;
   if(!object(data)||![200,'200'].includes(data.statusCode)||!object(d)||d.orderRefNumber!==s.reference||d.trackingNumber!==s.trackingNumber||minor(d.invoicePayment)!==BigInt(s.totalMinor))throw failed();
   const candidate=mapped.get(d.transactionStatus)??null;
   const carrierStatus=candidate||review.has(d.transactionStatus)?d.transactionStatus:null;
   const disposition=!candidate?'review':candidate===s.status?'unchanged':forward.get(s.status)?.has(candidate)?'candidate':'review';
   // This is an observation, not an authorized state transition. Carrier time,
   // event freshness, lifecycle rules and persistence must be verified separately.
   return {shipmentId,trackingNumber:s.trackingNumber,carrierStatus,currentStatus:s.status,candidateStatus:disposition==='review'?null:candidate,disposition,observedAt:new Date().toISOString(),shipmentWriteAllowed:false,paymentWriteAllowed:false};
  }catch{throw failed();}
 };
}
