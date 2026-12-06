import {isUuid} from './postex-booking-plans.mjs';
const minor = v => typeof v==='string' && /^(?:0|[1-9]\d{0,15})\.\d{2}$/.test(v) ? BigInt(v.replace('.','')) : null;
const quantity = v => Number.isSafeInteger(v) && v>0 && v<=99;
const blocked = reason => ({state:'blocked',reason,bookingAllowed:false});
const statuses = new Set(['pending','confirmed','processing']);
const money = n => `${n/100n}.${String(n%100n).padStart(2,'0')}`;
// Only consume an independently authorized, complete database snapshot. This
// is a dispatch preview, not a reservation, parcel measurement or booking.
export function previewDispatchGroups(s,requestId){
 if(!isUuid(requestId)||s?.requestId!==requestId||!isUuid(s.orderId)||s.currency!=='PKR'||s.paymentMethod!=='cod'||s.paymentStatus!=='unpaid'||!statuses.has(s.orderStatus)||s.orderEligible!==true||s.bookingExists!==false||s.pickupMode!=='vendor'||s.bookingEnabled!==false)return blocked('ORDER_NOT_ELIGIBLE');
 const [subtotal,shipping,tax,discount,total]=['subtotal','shipping','tax','discount','total'].map(k=>minor(s[k]));
 if([subtotal,shipping,tax,discount,total].some(n=>n===null)||subtotal<=0n||discount>subtotal||total<=0n||subtotal+shipping+tax-discount!==total||total>BigInt(Number.MAX_SAFE_INTEGER))return blocked('TOTAL_MISMATCH');
 if(!Array.isArray(s.lines)||!Number.isSafeInteger(s.itemCount)||s.itemCount<1||s.itemCount>100||s.lines.length!==s.itemCount)return blocked('INCOMPLETE_ORDER');
 const items=new Set(),requests=new Set(),groups=new Map();let sum=0n;
 for(const l of s.lines){
  const amount=minor(l?.subtotal);
  if(!isUuid(l?.itemId)||l.orderId!==s.orderId||!isUuid(l.vendorId)||items.has(l.itemId)||!quantity(l.quantity)||l.currency!=='PKR'||amount===null||amount<=0n||l.inventoryState!=='reserved'||l.allocatedQuantity!==0||!statuses.has(l.itemStatus))return blocked('INVALID_ITEM');
  items.add(l.itemId);sum+=amount;
  if(l.requestCount!==1||!isUuid(l.requestId)||requests.has(l.requestId)||l.requestQuantity!==l.quantity||l.requestVendorId!==l.vendorId||l.requestOrderId!==s.orderId||!isUuid(l.warehouseId)||l.warehouseVendorId!==l.vendorId||l.warehouseReady!==true||l.vendorActive!==true||l.mappingReady!==true)return blocked('DISPATCH_NOT_READY');
  requests.add(l.requestId);
  const key=`${l.vendorId}:${l.warehouseId}`;
  if(!groups.has(key))groups.set(key,{vendorId:l.vendorId,warehouseId:l.warehouseId,subtotal:0n,items:[]});
  const group=groups.get(key);group.subtotal+=amount;group.items.push({itemId:l.itemId,requestId:l.requestId,quantity:l.quantity});
 }
 if(!requests.has(requestId)||sum!==subtotal)return blocked('TOTAL_MISMATCH');
 // No proportional allocation policy is assumed. Only mathematically unambiguous
 // totals are displayed, and never authorized to collect or persist.
 const exact=groups.size===1||(shipping===0n&&tax===0n&&discount===0n);
 const result=[...groups.values()].sort((a,b)=>a.vendorId.localeCompare(b.vendorId)||a.warehouseId.localeCompare(b.warehouseId)).map(g=>({vendorId:g.vendorId,warehouseId:g.warehouseId,items:g.items.sort((a,b)=>a.itemId.localeCompare(b.itemId)),subtotal:money(g.subtotal),codCandidate:exact?money(groups.size===1?total:g.subtotal):null}));
 return {state:'preview',orderId:s.orderId,total:money(total),allocationStatus:exact?'unambiguous_preview':'allocation_required',groups:result,bookingAllowed:false};
}
export async function readDispatchPreview(db,requestId){
 if(!isUuid(requestId))return blocked('INVALID_REQUEST');
 try{
  const auth=await db.rpc('is_superadmin');
  if(auth.error||auth.data!==true)return blocked('UNAVAILABLE');
  const r=await db.rpc('cp_admin_postex_dispatch_preview',{p_request:requestId});
  return r.error?blocked('UNAVAILABLE'):previewDispatchGroups(r.data,requestId);
 }catch{return blocked('UNAVAILABLE');}
}
