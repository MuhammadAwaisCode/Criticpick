import test from 'node:test';
import assert from 'node:assert/strict';
import {createPostexBookingTransport} from '../src/lib/postex-booking-transport.mjs';
const payload={orderRefNumber:'CP-'+'a'.repeat(32),orderType:'Normal',invoicePayment:'123.45',invoiceDivision:0,items:1,cityName:'Lahore',customerName:'Fixture',customerPhone:'03000000000',deliveryAddress:'Fixture Street',pickupAddressCode:'FIXTURE',bookingWeight:1.25};
const body=JSON.stringify(payload,null,2);
const good=()=>Response.json({statusCode:'200',dist:{trackingNumber:'TEST-1',orderRefNumber:payload.orderRefNumber,privateField:'not returned'},extra:'not returned'});
const make=fetchImpl=>createPostexBookingTransport({environment:'uat',token:'fixture-token',fetchImpl});
test('exact bytes, fixed URL, token header, timeout signal, no redirects',async()=>{
 let calls=0;
 const send=make(async(url,opts)=>{calls++;assert.equal(url,'https://stg-api.postex.pk/services/integration/api/order/v3/create-order');assert.equal(opts.method,'POST');assert.equal(opts.headers.token,'fixture-token');assert.equal(opts.headers['Content-Type'],'application/json');assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');assert.ok(opts.signal instanceof AbortSignal);assert.deepEqual(opts.body,Buffer.from(body));return good();});
 assert.deepEqual(await send(body),{http:200,data:{statusCode:'200',dist:{trackingNumber:'TEST-1',orderRefNumber:payload.orderRefNumber}}});assert.equal(calls,1);
 await assert.rejects(send(body),/POSTEX_TRANSPORT_UNCONFIRMED/);assert.equal(calls,1);
});
for(const [name,token] of [['missing',undefined],['empty',''],['newline','a\nb'],['space','a b']])test(`invalid token: ${name}`,()=>assert.throws(()=>createPostexBookingTransport({environment:'uat',token,fetchImpl:()=>{throw Error('unexpected');}})));
test('missing fetch injection rejected',()=>assert.throws(()=>createPostexBookingTransport({environment:'uat',token:'fixture'})));
for(const [name,value] of [['bad json','{'],['array','[]'],['extra field',JSON.stringify({...payload,extra:1})],['wrong reference',JSON.stringify({...payload,orderRefNumber:'bad'})],['oversize','x'.repeat(8193)]])test(`invalid payload: ${name}`,async()=>{let n=0;const send=make(async()=>{n++;return good();});await assert.rejects(send(value));assert.equal(n,0);});
for(const [name,response] of [['non-json',()=>new Response('html')],['invalid JSON',()=>new Response('{',{headers:{'content-type':'application/json'}})],['oversize',()=>new Response('x'.repeat(65537),{headers:{'content-type':'application/json'}})],['invalid UTF-8',()=>new Response(new Uint8Array([255]),{headers:{'content-type':'application/json'}})],['array response',()=>Response.json([])]])test(`uncertain: ${name}`,async()=>{let n=0;const send=make(async()=>{n++;return response();});await assert.rejects(send(body),/POSTEX_TRANSPORT_UNCONFIRMED/);await assert.rejects(send(body));assert.equal(n,1);});
test('HTTP failure returns no raw response',async()=>assert.deepEqual(await make(async()=>new Response('private',{status:500}))(body),{http:500,data:null}));
test('network failure is sanitized and not retried',async()=>{let n=0;const send=make(async()=>{n++;throw Error('private token');});await assert.rejects(send(body),{message:'POSTEX_TRANSPORT_UNCONFIRMED'});await assert.rejects(send(body));assert.equal(n,1);});
test('simulated timeout is not retried',async()=>{let n=0;const send=make(async()=>{n++;throw new DOMException('timeout','TimeoutError');});await assert.rejects(send(body));await assert.rejects(send(body));assert.equal(n,1);});
test('competing calls on one instance send once',async()=>{let n=0;const send=make(async()=>{n++;return good();});const results=await Promise.allSettled([send(body),send(body)]);assert.equal(n,1);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);});
test('malformed response fields are redacted',async()=>assert.deepEqual(await make(async()=>Response.json({statusCode:{secret:'private'},dist:{trackingNumber:{secret:'private'},orderRefNumber:'private'}}))(body),{http:200,data:{statusCode:null,dist:{trackingNumber:null,orderRefNumber:null}}}));

test('booking transport requires explicit UAT and cannot target live or an arbitrary host',()=>{
 for(const environment of [undefined,'live','production','https://example.com']) assert.throws(()=>createPostexBookingTransport({environment,token:'fixture',fetchImpl:()=>{throw Error('unexpected');}}));
});
test('legacy payload without weight and invalid measurements never reach UAT',async()=>{
 const {bookingWeight,...legacy}=payload;
 for(const value of [legacy,{...payload,bookingWeight:0},{...payload,bookingWeight:-1},{...payload,bookingWeight:'1'},{...payload,bookingWeight:null},{...payload,items:0},{...payload,items:1.5}]){
  let calls=0;await assert.rejects(make(async()=>{calls++;return good();})(JSON.stringify(value)));assert.equal(calls,0);
 }
});
test('invalid COD amount or delivery fields never reach UAT',async()=>{
 for(const changes of [{invoicePayment:123.45},{invoicePayment:'0.00'},{invoicePayment:'123.456'},{invoicePayment:'99999999999999.99'},{customerPhone:'123'},{cityName:'Lahore\n'},{pickupAddressCode:''},{invoiceDivision:2}]){
  let calls=0;await assert.rejects(make(async()=>{calls++;return good();})(JSON.stringify({...payload,...changes})));assert.equal(calls,0);
 }
});
test('redirected successful response is unconfirmed',async()=>{
 const response=good();Object.defineProperty(response,'redirected',{value:true});await assert.rejects(make(async()=>response)(body));
});
