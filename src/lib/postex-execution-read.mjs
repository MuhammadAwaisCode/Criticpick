// Trusted server inputs only. Never creates orders, updates status or returns raw carrier data.
import {findReference,verifyTrackingIdentity} from './postex-execution-contract.mjs';
const base='https://api.postex.pk/services/integration/api/order/';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const tracking=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9-]{0,149}$/.test(v);
const result=(state,reason)=>({state,reason,retryAllowed:false,shipmentWriteAllowed:false});
export function validSnapshot(x,id) {
 return uuid(id)&&x?.id===id&&x.reference===`CP-${id.replaceAll('-','')}`&&Number.isSafeInteger(x.total_minor)&&x.total_minor>0&&typeof x.eligible==='boolean'&&typeof x.local_mapping_ready==='boolean'&&['undecided','central','vendor'].includes(x.draft_mode)&&x.booking_enabled===false&&['no_attempt','reserved','sending','uncertain','tracking_received','identity_matched'].includes(x.attempt_state)&&((['no_attempt','reserved','sending'].includes(x.attempt_state)&&x.known_tracking===null)||(x.attempt_state==='uncertain'&&(x.known_tracking===null||tracking(x.known_tracking)))||(['tracking_received','identity_matched'].includes(x.attempt_state)&&tracking(x.known_tracking)));
}
function pakistanDate(date) {
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
 const get=k=>parts.find(x=>x.type===k).value;
 return `${get('year')}-${get('month')}-${get('day')}`;
}
export function listWindow(now) {
 return {startDate:pakistanDate(new Date(now.getTime()-86400000)),endDate:pakistanDate(now),orderStatusId:'0'};
}
async function readJson(url,token,fetcher) {
 const response=await fetcher(url,{method:'GET',headers:{token,Accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
 if(response.status!==200||!response.body) throw Error('CARRIER_HTTP');
 const reader=response.body.getReader(); const decoder=new TextDecoder('utf-8',{fatal:true});
 let size=0,body='';
 try {
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2*1024*1024)throw Error('CARRIER_SIZE');body+=decoder.decode(value,{stream:true});}
  body+=decoder.decode();
 } finally {await reader.cancel().catch(()=>{});reader.releaseLock();}
 return JSON.parse(body);
}
export async function readRecovery(snapshot,id,token,fetcher=fetch,now=new Date()) {
 if(!validSnapshot(snapshot,id))return result('blocked','SNAPSHOT_INVALID');
 if(typeof token!=='string'||!token.trim()||token.trim()!==token||token.length>4096||token==='your_actual_api_token'||/[\x00-\x1f\x7f]/.test(token))return result('blocked','TOKEN_MISSING');
 try {
  // When a trusted attempt already has a tracking number, independently verify it.
  // Otherwise look up only the stable local proposal reference in the verified two-day window.
  let tn=snapshot.known_tracking;
  if(tn===null){
   const url=new URL(base+'v1/get-all-order');url.search=new URLSearchParams(listWindow(now)).toString();
   const match=findReference(200,await readJson(url,token,fetcher),snapshot.reference);
   if(match.state!=='candidate')return result('uncertain',match.reason);
   tn=match.trackingNumber;
  }
  const data=await readJson(base+'v1/track-order/'+encodeURIComponent(tn),token,fetcher);
  const verified=verifyTrackingIdentity(200,data,{reference:snapshot.reference,trackingNumber:tn,totalMinor:snapshot.total_minor});
  return verified.state==='identity_matched'?result('identity_matched','IDENTITY_MATCHED'):result('uncertain',verified.reason);
 } catch {return result('uncertain','CARRIER_RESPONSE_UNVERIFIED');}
}
