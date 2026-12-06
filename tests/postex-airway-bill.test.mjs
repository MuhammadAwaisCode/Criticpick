import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPostexAirwayBillReader} from '../src/lib/postex-airway-bill.mjs';
const id='00000000-0000-4000-8000-000000000001';
const fixture={id,providerCode:'POSTEX',identityMatched:true,trackingNumber:'FIXTURE-123'};
// Synthetic envelope, not a real printable label.
const bytes=Buffer.from('%PDF-1.7\nfixture\n%%EOF\n');
const pdf=(body=bytes,headers={})=>new Response(body,{status:200,headers:{'content-type':'application/pdf',...headers}});
const config={token:'fixture-token',resolveAuthorizedShipment:async()=>fixture,fetchImpl:async()=>pdf()};
const denied=/^Error: POSTEX_AIRWAY_BILL_UNAVAILABLE$/;
test('authorized single shipment, exact bytes and digest, fixed GET URL and safe options',async()=>{
 let calls=0;const read=createPostexAirwayBillReader({...config,fetchImpl:async(url,opts)=>{calls++;assert.equal(url,'https://api.postex.pk/services/integration/api/order/v1/get-invoice?trackingNumbers=FIXTURE-123');assert.equal(opts.method,'GET');assert.deepEqual(opts.headers,{token:'fixture-token',Accept:'application/pdf'});assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');assert.ok(opts.signal instanceof AbortSignal);assert.equal(opts.body,undefined);return pdf();}});
 const r=await read(id);assert.equal(calls,1);assert.deepEqual(r.bytes,bytes);assert.equal(r.sha256,createHash('sha256').update(bytes).digest('hex'));assert.equal(r.shipmentId,id);assert.equal(r.contentType,'application/pdf');
});
for(const [name,value] of [['missing',undefined],['empty',''],['space','bad token'],['newline','bad\ntoken']]) test('invalid token '+name,()=>assert.throws(()=>createPostexAirwayBillReader({...config,token:value}),denied));
for(const key of ['fetchImpl','resolveAuthorizedShipment']) test('missing '+key,()=>assert.throws(()=>createPostexAirwayBillReader({...config,[key]:undefined}),denied));
for(const [name,value] of [['denied',null],['wrong shipment',{...fixture,id:'other'}],['wrong provider',{...fixture,providerCode:'OTHER'}],['unverified',{...fixture,identityMatched:false}],['missing tracking',{...fixture,trackingNumber:null}],['multiple tracking numbers',{...fixture,trackingNumber:'A,B'}],['query injection',{...fixture,trackingNumber:'A&token=x'}]]) test(name+' never fetches',async()=>{let calls=0;const read=createPostexAirwayBillReader({...config,resolveAuthorizedShipment:async()=>value,fetchImpl:async()=>{calls++;return pdf();}});await assert.rejects(read(id),denied);assert.equal(calls,0);});
test('invalid shipment ID does not call authorization or transport',async()=>{let calls=0;const read=createPostexAirwayBillReader({...config,resolveAuthorizedShipment:async()=>{calls++;return fixture;},fetchImpl:async()=>{calls++;return pdf();}});await assert.rejects(read('../other'),denied);assert.equal(calls,0);});
for(const [name,make] of [['HTTP error',()=>new Response('private',{status:400})],['HTML',()=>pdf('<html>secret</html>',{'content-type':'text/html'})],['JSON',()=>pdf('{}',{'content-type':'application/json'})],['wrong PDF header',()=>pdf('bad\n%%EOF')],['missing EOF',()=>pdf('%PDF-1.7\n')],['oversize content length',()=>pdf(bytes,{'content-length':'5242881'})],['oversize streamed response',()=>pdf(Buffer.alloc(5242881))],['empty response',()=>pdf(null)],['redirected response',()=>{const r=pdf();Object.defineProperty(r,'redirected',{value:true});return r;}],['network failure',()=>{throw Error('secret token');}],['simulated timeout',()=>{throw new DOMException('private','TimeoutError');}]]) test(name+' fails closed without retry',async()=>{let calls=0;const read=createPostexAirwayBillReader({...config,fetchImpl:async()=>{calls++;return make();}});await assert.rejects(read(id),denied);assert.equal(calls,1);});
test('authorization error is sanitized',async()=>{const read=createPostexAirwayBillReader({...config,resolveAuthorizedShipment:async()=>{throw Error('secret customer address');}});await assert.rejects(read(id),denied);});
