// Server-side transport foundation. No default fetch, environment lookup or route.
// Construct only inside a future authorized execution service, once per fresh claim.
import { Buffer } from 'node:buffer';
import { TextDecoder } from 'node:util';
import { validNormalBookingPayload } from './postex-booking-preview.mjs';
// Only the documented UAT host is available until database and merchant release review.
const URL = 'https://stg-api.postex.pk/services/integration/api/order/v3/create-order';
const MAX_RESPONSE = 65536;
const validBody = body => {
  if (typeof body !== 'string' || Buffer.byteLength(body,'utf8') > 8192) return false;
  try { return validNormalBookingPayload(JSON.parse(body)); } catch { return false; }
};
const failed = () => new Error('POSTEX_TRANSPORT_UNCONFIRMED');
export function createPostexBookingTransport({environment,token,fetchImpl}={}) {
  if (environment !== 'uat' || typeof fetchImpl !== 'function' || typeof token !== 'string' || !token || token.length>4096 || /[^\x21-\x7e]/.test(token)) throw failed();
  let used=false;
  return async function send(body) {
    if (used) throw failed();
    used=true; // Never reuse even after validation, timeout or transport failure.
    if (!validBody(body)) throw failed();
    const signal=AbortSignal.timeout(15000);
    try {
      const response=await fetchImpl(URL,{method:'POST',headers:{token,Accept:'application/json','Content-Type':'application/json'},body:Buffer.from(body,'utf8'),redirect:'error',cache:'no-store',signal});
      if (response.redirected) { await response.body?.cancel(); throw failed(); }
      if (response.status!==200) {
        await response.body?.cancel();
        return {http:response.status,data:null};
      }
      if (!/^application\/json(?:\s*;|\s*$)/i.test(response.headers.get('content-type')??'')) {
        await response.body?.cancel(); throw failed();
      }
      const reader=response.body?.getReader();
      if (!reader) throw failed();
      let size=0; const chunks=[];
      try {
        for (;;) {
          const {done,value}=await reader.read();
          if (done) break;
          size+=value.byteLength;
          if(size>MAX_RESPONSE) {await reader.cancel(); throw failed();}
          chunks.push(Buffer.from(value));
        }
      } finally {reader.releaseLock();}
      const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
      if (!data || typeof data!=='object' || Array.isArray(data)) throw failed();
      // Return only fields the existing runner needs, never raw customer/API data.
      const dist=data.dist;
      return {http:200,data:{statusCode:[200,'200'].includes(data.statusCode)?data.statusCode:null,dist:{
        trackingNumber:typeof dist?.trackingNumber==='string' && /^[A-Za-z0-9][A-Za-z0-9-]{0,149}$/.test(dist.trackingNumber)?dist.trackingNumber:null,
        orderRefNumber:dist?.orderRefNumber===undefined?undefined:typeof dist.orderRefNumber==='string' && /^CP-[0-9a-f]{32}$/.test(dist.orderRefNumber)?dist.orderRefNumber:null
      }}};
    } catch { throw failed(); }
  };
}
