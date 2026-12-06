// Server-side only. Resolver must authorize the current actor and derive
// identity from a persisted verified shipment, never from browser fields.
const endpoint = 'https://api.postex.pk/services/integration/api/order/v1/payment-status/';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tracking = /^[A-Za-z0-9][A-Za-z0-9-]{0,149}$/;
const reference = /^CP-[0-9a-f]{32}$/;
const limit = 64 * 1024;
const valid = (x, re) => typeof x === 'string' && re.test(x);
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const failed = () => new Error('POSTEX_COD_OBSERVATION_UNAVAILABLE');
const states = new Set(['booked','picked_up','in_transit','out_for_delivery','delivered','delivery_failed','return_in_transit','returned']);
const discard = async response => { try { await response.body?.cancel(); } catch { /* no raw errors */ } };
// Optional evidence fields are NOT proof of a receipt or a valid date.
function present(value) {
  if (value == null || value === '') return false;
  if (typeof value !== 'string' || value.length > 256 || /[\u0000-\u001f\u007f]/.test(value) || !value.trim()) throw failed();
  return true;
}
export function createPostexCodObserver({token, fetchImpl, resolveAuthorizedShipment} = {}) {
  if (typeof token !== 'string' || !token || token.length > 4096 || /[^\x21-\x7e]/.test(token) || typeof fetchImpl !== 'function' || typeof resolveAuthorizedShipment !== 'function') throw failed();
  return async function observe(shipmentId) {
    if (!valid(shipmentId, uuid)) throw failed();
    try {
      const s = await resolveAuthorizedShipment(shipmentId);
      if (s?.id !== shipmentId || s.providerCode !== 'POSTEX' || s.identityMatched !== true || s.currency !== 'PKR' || !valid(s.reference, reference) || !valid(s.trackingNumber, tracking) || !states.has(s.status) || !Number.isSafeInteger(s.totalMinor) || s.totalMinor <= 0) throw failed();
      const response = await fetchImpl(endpoint + encodeURIComponent(s.trackingNumber), {method:'GET', headers:{token, Accept:'application/json'}, cache:'no-store', redirect:'error', signal:AbortSignal.timeout(15000)});
      if (response.status !== 200 || response.redirected || !/^application\/json(?:\s*;|\s*$)/i.test(response.headers.get('content-type') ?? '')) { await discard(response); throw failed(); }
      const length = response.headers.get('content-length');
      if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) { await discard(response); throw failed(); }
      const reader = response.body?.getReader();
      if (!reader) throw failed();
      const chunks = []; let size = 0;
      try {
        for (;;) {
          const {done,value} = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > limit) { await reader.cancel(); throw failed(); }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const c of chunks) { bytes.set(c,offset); offset += c.byteLength; }
      const data = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
      const d = data?.dist;
      if (!object(data) || ![200,'200'].includes(data.statusCode) || !object(d) || d.orderRefNumber !== s.reference || d.trackingNumber !== s.trackingNumber || typeof d.settle !== 'boolean') throw failed();
      const indicators = {settlementDatePresent:present(d.settlementDate), upfrontDatePresent:present(d.upfrontPaymentDate), upfrontReceiptPresent:present(d.cprNumber_1), reserveDatePresent:present(d.reservePaymentDate), reserveReceiptPresent:present(d.cprNumber_2)};
      // No settlement amounts or raw receipt values are available as verified evidence.
      // A carrier's reported flag is only an observation, including when true.
      return {shipmentId, carrierReportsSettled:d.settle, indicators, disposition:'reconciliation_required', observedAt:new Date().toISOString(), bankReceiptVerified:false, paymentWriteAllowed:false, ledgerWriteAllowed:false, payoutAllowed:false};
    } catch { throw failed(); }
  };
}
