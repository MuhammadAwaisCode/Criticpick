import 'server-only';

const id = v => typeof v === 'string' && v.length > 0 && v.length <= 200 && v.trim() === v && !/[\u0000-\u001f\u007f]/.test(v);
const statuses = new Set(['pending','booked','picked_up','in_transit','out_for_delivery','delivered','failed','returned','cancelled']);
const timestamp = v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
// Input is persisted, independently verified order lines; never accept caller-supplied ownership.
export function groupShipmentLines(lines) {
  if (!Array.isArray(lines) || !lines.length || lines.length > 100) throw Error('Invalid shipment lines');
  const seen = new Set(), groups = new Map();
  for (const line of lines) {
    if (!line || !id(line.id) || seen.has(line.id) || !id(line.warehouseId) || !(line.affiliateId === null || id(line.affiliateId)) || !(line.inHouse === true && line.vendorId === null || line.inHouse === false && id(line.vendorId)) || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) throw Error('Invalid shipment line');
    seen.add(line.id);
    const key = JSON.stringify([line.vendorId,line.warehouseId,line.affiliateId]);
    if (!groups.has(key)) groups.set(key,{vendorId:line.vendorId,warehouseId:line.warehouseId,affiliateId:line.affiliateId,lines:[]});
    groups.get(key).lines.push({id:line.id,quantity:line.quantity});
  }
  return [...groups.values()];
}
export function shipmentView(shipment, actor) {
  if (!shipment || !actor || shipment.environment !== 'live' || shipment.synthetic !== false || !id(shipment.id) || !statuses.has(shipment.status) || !id(actor.id) || actor.authorized !== true) return null;
  const allowed = actor.role === 'customer' && actor.id === shipment.customerId || actor.role === 'vendor' && id(actor.vendorId) && actor.vendorId === shipment.vendorId || actor.role === 'affiliate' && actor.id === shipment.affiliateId || actor.role === 'super_admin' && actor.aal === 'aal2';
  if (!allowed) return null;
  return {id:shipment.id,status:shipment.status,trackingNumber:actor.role !== 'affiliate' && id(shipment.trackingNumber) ? shipment.trackingNumber : null};
}
export function matchesCourierObservation(shipment,event) {
  if (!shipment || !event || shipment.environment !== 'live' || event.environment !== 'live' || shipment.synthetic !== false || event.synthetic !== false || !statuses.has(event.status) || !timestamp(event.observedAt)) return false;
  if (shipment.observedAt !== null && (!timestamp(shipment.observedAt) || Date.parse(event.observedAt) <= Date.parse(shipment.observedAt))) return false;
  return ['shipmentId','merchantId','trackingNumber'].every(k=>id(shipment[k]) && shipment[k] === event[k]);
}
