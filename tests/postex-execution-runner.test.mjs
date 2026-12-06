import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { executeClaimedBooking } from '../src/lib/postex-execution-runner.mjs';
const requestId = '00000000-0000-4000-8000-000000000001';
const attemptId = '00000000-0000-4000-8000-000000000002';
const reference = `CP-${requestId.replaceAll('-', '')}`;
const input = {requestId, policyRevision:2};
const body = `{ "orderRefNumber": "${reference}", "customerName": "Fixture — test" }`;
const hash = s => createHash('sha256').update(s,'utf8').digest('hex');
const claim = {state:'claimed',fresh:true,requestId,attemptId,policyRevision:2,payloadBody:body,payloadSha256:hash(body)};
const response = {http:200,data:{statusCode:'200',dist:{trackingNumber:'FIXTURE-001'}}};
const make = (overrides={}) => {
  const calls=[];
  const adapters={claim:async x=>{calls.push(['claim',x]);return claim;},send:async x=>{calls.push(['send',x]);return response;},record:async x=>{calls.push(['record',x]);return {...x};},...overrides};
  return {calls,adapters};
};
test('successful candidate: claim, exact bytes, evidence; never booked',async()=>{
  const {calls,adapters}=make();const r=await executeClaimedBooking(input,adapters);
  assert.equal(r.state,'tracking_received');assert.equal(r.trackingNumber,'FIXTURE-001');assert.equal(r.shipmentWriteAllowed,false);assert.equal(r.retryAllowed,false);
  assert.deepEqual(calls,[['claim',input],['send',body],['record',{requestId,attemptId,state:'tracking_received',trackingNumber:'FIXTURE-001'}]]);
});
test('bad request does not claim',async()=>{const {calls,adapters}=make();assert.equal((await executeClaimedBooking({requestId:'bad',policyRevision:2},adapters)).state,'blocked');assert.equal(calls.length,0);});
test('bad revision does not claim',async()=>{const {calls,adapters}=make();assert.equal((await executeClaimedBooking({...input,policyRevision:-1},adapters)).state,'blocked');assert.equal(calls.length,0);});
test('missing adapter fails closed',async()=>{assert.equal((await executeClaimedBooking(input,{})).state,'blocked');});
for(const [name,value] of Object.entries({not_claimed:{state:'not_claimed'},replayed:{...claim,fresh:false},wrong_request:{...claim,requestId:attemptId},wrong_revision:{...claim,policyRevision:3},wrong_attempt:{...claim,attemptId:'bad'},tampered_body:{...claim,payloadBody:body+' '},wrong_reference:{...claim,payloadBody:'{}',payloadSha256:hash('{}')},invalid_json:{...claim,payloadBody:'{',payloadSha256:hash('{')}})){
  test(`${name}: never sends`,async()=>{const {calls,adapters}=make({claim:async()=>value});const r=await executeClaimedBooking(input,adapters);assert.notEqual(r.state,'tracking_received');assert.equal(r.retryAllowed,false);assert.deepEqual(calls,[]);});
}
test('claim exception never sends',async()=>{const {calls,adapters}=make({claim:async()=>{throw Error('private');}});assert.deepEqual(await executeClaimedBooking(input,adapters),{state:'reconciliation_required',reason:'CLAIM_UNCONFIRMED',retryAllowed:false,shipmentWriteAllowed:false});assert.deepEqual(calls,[]);});
for(const [name,send] of Object.entries({timeout:async()=>{throw Error('private');},http_failure:async()=>({http:500,data:response.data}),bad_tracking:async()=>({http:200,data:{statusCode:200,dist:{trackingNumber:'invalid tracking'}}}),conflicting_reference:async()=>({http:200,data:{statusCode:200,dist:{trackingNumber:'FIXTURE-001',orderRefNumber:'other'}}}),empty_response:async()=>null})){
  test(`${name}: uncertain, no retry`,async()=>{let sends=0;const {calls,adapters}=make({send:async()=>{sends++;return send();}});const r=await executeClaimedBooking(input,adapters);assert.equal(r.state,'uncertain');assert.equal(r.retryAllowed,false);assert.equal(sends,1);assert.deepEqual(calls.at(-1),['record',{requestId,attemptId,state:'uncertain'}]);});
}
for(const [name,record] of Object.entries({record_failure:async()=>{throw Error('private');},record_mismatch:async x=>({...x,attemptId:requestId}),tracking_mismatch:async x=>({...x,trackingNumber:'OTHER'}),record_missing:async()=>null})){
  test(`${name}: reconciliation required`,async()=>{const {calls,adapters}=make({record});const r=await executeClaimedBooking(input,adapters);assert.equal(r.state,'reconciliation_required');assert.equal(r.retryAllowed,false);assert.equal(calls.filter(x=>x[0]==='send').length,1);assert.equal('trackingNumber' in r,false);});
}
test('simulated competing claims: only one winning send',async()=>{let claimed=false,sends=0;const {adapters}=make({claim:async()=>{if(claimed)return {state:'not_claimed'};claimed=true;return claim;},send:async()=>{sends++;return response;}});const results=await Promise.all([executeClaimedBooking(input,adapters),executeClaimedBooking(input,adapters)]);assert.equal(sends,1);assert.deepEqual(results.map(x=>x.state).sort(),['blocked','tracking_received']);});
