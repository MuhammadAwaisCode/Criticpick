// Pure carrier response validation. No network, credentials, or database writes.
// Only call with trusted server-side responses; never treat as authorization.
const ref = x => typeof x === 'string' && /^CP-[0-9a-f]{32}$/.test(x);
const tracking = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9-]{0,149}$/.test(x);
const success = (http, data) => http === 200 && (data?.statusCode === '200' || data?.statusCode === 200);
const unknown = reason => ({state:'uncertain',reason,retryAllowed:false,shipmentWriteAllowed:false});
// A lost response or rejection is never sufficient proof that creation did not happen.
export function classifyCreation(http, data) {
  if (!success(http,data) || !tracking(data?.dist?.trackingNumber)) return unknown('CREATE_NOT_CONFIRMED');
  return {state:'tracking_received',trackingNumber:data.dist.trackingNumber,retryAllowed:false,shipmentWriteAllowed:false};
}
// A unique reference match in a successful list response is a candidate, not proof
// of completeness or identity; require independent tracking lookup before persistence.
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
// List entries may be flat or wrapped in trackingResponse. Reject conflicting
// identities rather than silently preferring one representation.
function listIdentity(row) {
  if (!object(row)) return null;
  const nested = Object.hasOwn(row, 'trackingResponse');
  const item = nested ? row.trackingResponse : row;
  if (!object(item) || typeof item.orderRefNumber !== 'string' || !tracking(item.trackingNumber)) return null;
  if (nested && ['orderRefNumber','trackingNumber'].some(k => Object.hasOwn(row,k) && row[k] !== item[k])) return null;
  return {reference:item.orderRefNumber,trackingNumber:item.trackingNumber};
}
export function findReference(http,data,reference) {
  if (!ref(reference) || !success(http,data) || !Array.isArray(data.dist) || data.dist.length > 10000) return unknown('LIST_INVALID');
  const rows=data.dist.map(listIdentity);
  if(rows.some(x=>x===null)) return unknown('LIST_INVALID');
  const matches=rows.filter(x=>x.reference===reference);
  if(matches.length!==1) return unknown(matches.length>1?'DUPLICATE_REFERENCE':'MATCH_NOT_CONFIRMED');
  const candidate=matches[0];
  if(rows.filter(x=>x.trackingNumber===candidate.trackingNumber).length!==1) return unknown('DUPLICATE_TRACKING');
  return {state:'candidate',trackingNumber:candidate.trackingNumber,retryAllowed:false,shipmentWriteAllowed:false};
}
// Compare reference, tracking and exact COD amount; do not infer delivery or payment.
const minor = x => {
  if (typeof x !== 'number' && typeof x !== 'string') return null;
  const s=String(x); if(!/^\d{1,13}(?:\.\d{1,2})?$/.test(s)) return null;
  const [a,b='']=s.split('.'); return BigInt(a)*100n+BigInt(b.padEnd(2,'0'));
};
export function verifyTrackingIdentity(http,data,expected) {
  const d=data?.dist;
  if(!ref(expected?.reference)||!tracking(expected?.trackingNumber)||!Number.isSafeInteger(expected?.totalMinor)||expected.totalMinor<=0||!success(http,data)||d?.orderRefNumber!==expected.reference||d?.trackingNumber!==expected.trackingNumber||minor(d?.invoicePayment)!==BigInt(expected.totalMinor)) return unknown('TRACKING_MISMATCH');
  return {state:'identity_matched',trackingNumber:expected.trackingNumber,retryAllowed:false,shipmentWriteAllowed:false};
}
