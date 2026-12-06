// Server-side foundation only. The caller must supply a trusted authorization
// adapter that resolves a persisted, verified shipment for the current actor.
// Never construct this from browser-supplied identity, tracking or permissions.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
const endpoint='https://api.postex.pk/services/integration/api/order/v1/get-invoice';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tracking=/^[A-Za-z0-9][A-Za-z0-9-]{0,149}$/;
const limit=5*1024*1024;
const failed=()=>new Error('POSTEX_AIRWAY_BILL_UNAVAILABLE');
const discard=async response=>{try { await response.body?.cancel(); } catch { /* no raw error */ }};
export function createPostexAirwayBillReader({token,fetchImpl,resolveAuthorizedShipment}={}) {
  if(typeof token!=='string'||!token||token.length>4096||/[^\x21-\x7e]/.test(token)||typeof fetchImpl!=='function'||typeof resolveAuthorizedShipment!=='function') throw failed();
  return async function read(shipmentId) {
    if(typeof shipmentId!=='string'||!uuid.test(shipmentId)) throw failed();
    try {
      const shipment=await resolveAuthorizedShipment(shipmentId);
      if(shipment?.id!==shipmentId||shipment.providerCode!=='POSTEX'||shipment.identityMatched!==true||typeof shipment.trackingNumber!=='string'||!tracking.test(shipment.trackingNumber)) throw failed();
      const url=new URL(endpoint);
      url.searchParams.set('trackingNumbers',shipment.trackingNumber);
      const signal=AbortSignal.timeout(15000);
      const response=await fetchImpl(url.toString(),{method:'GET',headers:{token,Accept:'application/pdf'},cache:'no-store',redirect:'error',signal});
      if(response.status!==200||response.redirected||!/^application\/pdf(?:\s*;|\s*$)/i.test(response.headers.get('content-type')??'')) {await discard(response);throw failed();}
      const length=response.headers.get('content-length');
      if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit)) {await discard(response);throw failed();}
      const reader=response.body?.getReader();
      if(!reader) throw failed();
      let size=0; const chunks=[];
      try {
        for(;;) {
          const {done,value}=await reader.read();
          if(done) break;
          size+=value.byteLength;
          if(size>limit) {await reader.cancel();throw failed();}
          chunks.push(Buffer.from(value));
        }
      } finally {reader.releaseLock();}
      const bytes=Buffer.concat(chunks,size);
      // Envelope checks only, NOT full PDF parsing, malware screening or proof
      // that the printed label matches the shipment. Keep bytes private.
      if(!/^%PDF-(?:1\.[0-7]|2\.0)(?:\r\n|\r|\n)/.test(bytes.subarray(0,12).toString('latin1'))||! /%%EOF[\x09\x0a\x0c\x0d\x20]*$/.test(bytes.subarray(-1024).toString('latin1'))) throw failed();
      return {shipmentId,bytes,sha256:createHash('sha256').update(bytes).digest('hex'),contentType:'application/pdf'};
    } catch {throw failed();}
  };
}
