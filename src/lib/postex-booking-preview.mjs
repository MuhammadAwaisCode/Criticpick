// Pure offline preview, NOT an authorization boundary or a carrier client.
// Inputs are synthetic or trusted server-side snapshots only. Never send this
// output to PostEx until account rules and a real booking executor are approved.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const text=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
// Weight is in the carrier-confirmed unit; no unit conversion or default is assumed.
const weight=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=Number.MAX_SAFE_INTEGER;
const amount=v=>typeof v==='string'&&/^(?:0|[1-9]\d{0,12})\.\d{2}$/.test(v)&&BigInt(v.replace('.',''))>0n&&BigInt(v.replace('.',''))<=BigInt(Number.MAX_SAFE_INTEGER);
export function validNormalBookingPayload(p) {
 const keys=['orderRefNumber','orderType','invoicePayment','invoiceDivision','items','cityName','customerName','customerPhone','deliveryAddress','pickupAddressCode','bookingWeight'];
 return !!p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===keys.length&&keys.every(k=>Object.hasOwn(p,k))&&
  typeof p.orderRefNumber==='string'&&/^CP-[0-9a-f]{32}$/.test(p.orderRefNumber)&&p.orderType==='Normal'&&amount(p.invoicePayment)&&
  [0,1].includes(p.invoiceDivision)&&positive(p.items)&&weight(p.bookingWeight)&&text(p.cityName,100)&&text(p.customerName,150)&&
  typeof p.customerPhone==='string'&&/^03\d{9}$/.test(p.customerPhone)&&text(p.deliveryAddress,500)&&text(p.pickupAddressCode,150);
}
const reject=code=>({state:'blocked',reason:code,bookingAllowed:false});
export function buildNormalBookingPreview({mode,order,request,origin,registeredCodes,deliveryCities,invoiceDivision,parcel}={}) {
  if(!['central','vendor'].includes(mode)) return reject('PICKUP_MODE_UNDECIDED');
  if(!order||!request||!origin||!uuid(order.id)||!uuid(order.vendorId)||!uuid(order.itemId)||!uuid(request.id)||!uuid(request.warehouseId)) return reject('MISSING_CONTEXT');
  if(request.orderId!==order.id||request.vendorId!==order.vendorId||request.itemId!==order.itemId||request.kind!=='dispatch'||request.status!=='requested') return reject('DISPATCH_SCOPE');
  // No speculative multi-item, multi-vendor or partial COD allocation.
  if(order.currency!=='PKR'||order.paymentMethod!=='cod'||order.paymentStatus!=='unpaid'||!['pending','confirmed','processing'].includes(order.status)||order.itemCount!==1||order.vendorCount!==1||!positive(order.quantity)||request.quantity!==order.quantity||order.allocatedQuantity!==0||order.inventoryState!=='reserved'||!positive(order.totalMinor)) return reject('ORDER_NOT_ELIGIBLE');
  if(origin.mode!==mode||!text(origin.pickupCode,150)||!Array.isArray(registeredCodes)||registeredCodes.filter(x=>x===origin.pickupCode).length!==1) return reject('PICKUP_NOT_REGISTERED');
  if(mode==='vendor'&&(origin.vendorId!==order.vendorId||origin.warehouseId!==request.warehouseId||origin.warehouseActive!==true||origin.mappingActive!==true)) return reject('VENDOR_PICKUP_SCOPE');
  // Central pickup must represent actual custody, not just a shared code.
  if(mode==='central'&&(!uuid(origin.hubId)||origin.custodyOrderId!==order.id||origin.custodyConfirmed!==true)) return reject('CENTRAL_CUSTODY_REQUIRED');
  if(!text(order.city,100)||!Array.isArray(deliveryCities)||!deliveryCities.includes(order.city)||!text(order.customerName,150)||!/^03\d{9}$/.test(order.customerPhone??'')||!text(order.deliveryAddress,500)) return reject('DELIVERY_DETAILS');
  if(!Number.isSafeInteger(invoiceDivision)||![0,1].includes(invoiceDivision)) return reject('PARCEL_DIVISION_UNCONFIRMED');
  // A physical packing record must provide pieces and weight separately from sale quantity.
  if(parcel?.requestId!==request.id||parcel?.verified!==true||!positive(parcel.items)||!weight(parcel.bookingWeight)) return reject('PARCEL_MEASUREMENT_REQUIRED');
  const minor=BigInt(order.totalMinor);
  const invoicePayment=`${minor/100n}.${String(minor%100n).padStart(2,'0')}`;
  const payload={orderRefNumber:`CP-${request.id.toLowerCase().replaceAll('-', '')}`,orderType:'Normal',invoicePayment,invoiceDivision,items:parcel.items,cityName:order.city,customerName:order.customerName,customerPhone:order.customerPhone,deliveryAddress:order.deliveryAddress,pickupAddressCode:origin.pickupCode,bookingWeight:parcel.bookingWeight};
  return validNormalBookingPayload(payload)?{state:'preview',bookingAllowed:false,payload}:reject('PAYLOAD_INVALID');
}
