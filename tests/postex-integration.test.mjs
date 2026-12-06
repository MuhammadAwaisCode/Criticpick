// Offline integration: real helper modules, fake network and fake journal only.
// Never load .env.local, use a real token, or connect to Supabase in this suite.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { freezeBookingPayload } from '../src/lib/postex-payload-freeze.mjs';
import { executeClaimedBooking } from '../src/lib/postex-execution-runner.mjs';
import { createPostexBookingTransport } from '../src/lib/postex-booking-transport.mjs';
import { findReference, verifyTrackingIdentity } from '../src/lib/postex-execution-contract.mjs';
import { createPostexShipmentTracker } from '../src/lib/postex-shipment-tracking.mjs';
import { createPostexAirwayBillReader } from '../src/lib/postex-airway-bill.mjs';
import { createPostexCodObserver } from '../src/lib/postex-cod-observation.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const requestId=id(1),attemptId=id(2),shipmentId=id(3),orderId=id(4),vendorId=id(5),itemId=id(6),warehouseId=id(7);
const reference=`CP-${requestId.replaceAll('-','')}`, trackingNumber='FIXTURE-001', totalMinor=12345, policyRevision=2;
const identity={orderRefNumber:reference,trackingNumber,invoicePayment:'123.45'};
const expected={reference,trackingNumber,totalMinor,policyRevision};
const token='fixture-not-a-real-token';
const json=dist=>new Response(JSON.stringify({statusCode:200,dist}),{headers:{'content-type':'application/json'}});
const payloadInput=()=>({mode:'vendor',order:{id:orderId,vendorId,itemId,currency:'PKR',paymentMethod:'cod',paymentStatus:'unpaid',status:'pending',itemCount:1,vendorCount:1,quantity:2,allocatedQuantity:0,inventoryState:'reserved',totalMinor,city:'Lahore',customerName:'Fixture — customer',customerPhone:'03000000000',deliveryAddress:'Fixture Street'},request:{id:requestId,orderId,vendorId,itemId,warehouseId,kind:'dispatch',status:'requested',quantity:2},origin:{mode:'vendor',pickupCode:'FIXTURE',vendorId,warehouseId,warehouseActive:true,mappingActive:true},registeredCodes:['FIXTURE'],deliveryCities:['Lahore'],invoiceDivision:0,parcel:{requestId,verified:true,items:1,bookingWeight:1.25}});
const input={requestId,policyRevision};
function harness({create=()=>json(identity),recordFailure=false,claimFailure=false,tamper=false}={}){
 const frozen=freezeBookingPayload(payloadInput(),expected);
 assert.equal(frozen.state,'frozen_preview');assert.equal(frozen.bookingAllowed,false);
 let state='reserved',sends=0;const calls=[];
 const claim=async x=>{calls.push('claim');assert.deepEqual(x,input);if(claimFailure)throw Error('fixture');if(state!=='reserved')return {state:'not_claimed'};state='sending';return {...frozen,state:'claimed',fresh:true,requestId,attemptId,payloadBody:tamper?frozen.payloadBody+' ':frozen.payloadBody};};
 const record=async x=>{calls.push('record');assert.equal(state,'sending');assert.equal(x.requestId,requestId);assert.equal(x.attemptId,attemptId);if(recordFailure)throw Error('fixture');state=x.state;return {...x};};
 const makeSend=()=>createPostexBookingTransport({environment:'uat',token,fetchImpl:async(url,opts)=>{calls.push('send');sends++;assert.equal(state,'sending');assert.equal(url,'https://stg-api.postex.pk/services/integration/api/order/v3/create-order');assert.equal(opts.method,'POST');assert.equal(opts.body.toString('utf8'),frozen.payloadBody);assert.equal(opts.redirect,'error');return create();}});
 return {run:()=>executeClaimedBooking(input,{claim,record,send:makeSend()}),state:()=>state,sends:()=>sends,calls,frozen};
}
function readers({authorized=true,verified=true,trackingResponse=()=>json({...identity,transactionStatus:'Delivered'}),paymentResponse=()=>json({...identity,settle:true,cprNumber_1:'PRIVATE-FIXTURE-RECEIPT'})}={}){
 const calls=[];const shipment={id:shipmentId,providerCode:'POSTEX',identityMatched:verified,currency:'PKR',reference,trackingNumber,totalMinor,status:'booked'};
 const resolveAuthorizedShipment=async x=>authorized&&x===shipmentId?shipment:null;
 const pdf=Buffer.from('%PDF-1.4\nfixture only\n%%EOF\n');
 const fetchImpl=async(url,opts)=>{calls.push(url);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');assert.equal(opts.headers.token,token);const u=new URL(url);assert.equal(u.origin,'https://api.postex.pk');if(u.pathname.endsWith('/track-order/'+trackingNumber))return trackingResponse();if(u.pathname.endsWith('/payment-status/'+trackingNumber))return paymentResponse();if(u.pathname.endsWith('/get-invoice')&&u.searchParams.get('trackingNumbers')===trackingNumber)return new Response(pdf,{headers:{'content-type':'application/pdf'}});throw Error('unexpected fixture URL');};
 const deps={token,fetchImpl,resolveAuthorizedShipment};
 return {calls,pdf,track:createPostexShipmentTracker(deps),label:createPostexAirwayBillReader(deps),cod:createPostexCodObserver(deps)};
}
test('real freeze → runner → transport → journal adapter: exact payload and candidate only',async()=>{const h=harness();const r=await h.run();assert.equal(r.state,'tracking_received');assert.equal(h.state(),'tracking_received');assert.equal(r.shipmentWriteAllowed,false);assert.equal(r.retryAllowed,false);assert.deepEqual(h.calls,['claim','send','record']);});
test('two runner calls with separate transport instances: one mock claim wins',async()=>{const h=harness();const r=await Promise.all([h.run(),h.run()]);assert.deepEqual(r.map(x=>x.state).sort(),['blocked','tracking_received']);assert.equal(h.sends(),1);});
test('lost HTTP response remains uncertain; fresh invocation cannot resend',async()=>{const h=harness({create:()=>{throw Error('fixture network loss');}});assert.equal((await h.run()).state,'uncertain');assert.equal((await h.run()).state,'blocked');assert.equal(h.state(),'uncertain');assert.equal(h.sends(),1);});
test('lost evidence write acknowledgment blocks second send',async()=>{const h=harness({recordFailure:true});assert.equal((await h.run()).state,'reconciliation_required');assert.equal((await h.run()).state,'blocked');assert.equal(h.state(),'sending');assert.equal(h.sends(),1);});
test('tampered stored body never reaches real transport',async()=>{const h=harness({tamper:true});assert.equal((await h.run()).state,'reconciliation_required');assert.equal(h.sends(),0);});
test('unconfirmed claim never reaches transport',async()=>{const h=harness({claimFailure:true});assert.equal((await h.run()).state,'reconciliation_required');assert.equal(h.sends(),0);});
test('conflicting carrier reference becomes uncertain after sanitization',async()=>{const h=harness({create:()=>json({...identity,orderRefNumber:'WRONG'})});assert.equal((await h.run()).state,'uncertain');assert.equal(h.sends(),1);});
test('uncertain recovery list is candidate only; independent exact identity still grants no writes',()=>{const found=findReference(200,{statusCode:200,dist:[{trackingResponse:identity}]},reference);assert.equal(found.state,'candidate');assert.equal(found.retryAllowed,false);assert.equal(found.shipmentWriteAllowed,false);const matched=verifyTrackingIdentity(200,{statusCode:200,dist:identity},expected);assert.equal(matched.state,'identity_matched');assert.equal(matched.shipmentWriteAllowed,false);assert.equal(verifyTrackingIdentity(200,{statusCode:200,dist:{...identity,invoicePayment:'123.46'}},expected).state,'uncertain');});
test('duplicate recovery reference cannot authorize another booking',()=>{const r=findReference(200,{statusCode:200,dist:[identity,{...identity,trackingNumber:'FIXTURE-002'}]},reference);assert.equal(r.state,'uncertain');assert.equal(r.retryAllowed,false);});
for(const [name,options] of Object.entries({denied:{authorized:false},unverified:{verified:false}}))test(`${name}: all three read helpers deny before HTTP`,async()=>{const r=readers(options);await Promise.all([assert.rejects(r.track(shipmentId)),assert.rejects(r.label(shipmentId)),assert.rejects(r.cod(shipmentId))]);assert.deepEqual(r.calls,[]);});
test('verified synthetic shipment: tracking candidate, private PDF, COD observation only',async()=>{const r=readers();const [t,l,c]=await Promise.all([r.track(shipmentId),r.label(shipmentId),r.cod(shipmentId)]);assert.equal(t.candidateStatus,'delivered');assert.equal(t.shipmentWriteAllowed,false);assert.equal(t.paymentWriteAllowed,false);assert.deepEqual(l.bytes,r.pdf);assert.equal(l.sha256,createHash('sha256').update(r.pdf).digest('hex'));assert.equal(c.carrierReportsSettled,true);assert.equal(c.bankReceiptVerified,false);assert.equal(c.paymentWriteAllowed,false);assert.equal(c.ledgerWriteAllowed,false);assert.equal(c.payoutAllowed,false);assert.ok(!JSON.stringify(c).includes('PRIVATE-FIXTURE-RECEIPT'));assert.equal(r.calls.length,3);});
test('mismatched tracking and payment observations fail independently',async()=>{const r=readers({trackingResponse:()=>json({...identity,invoicePayment:'123.46',transactionStatus:'Delivered'}),paymentResponse:()=>json({...identity,trackingNumber:'OTHER',settle:true})});await Promise.all([assert.rejects(r.track(shipmentId)),assert.rejects(r.cod(shipmentId))]);assert.equal(r.calls.length,2);});

test('booking preview requires verified physical parcel evidence tied to this request',()=>{
 for(const parcel of [undefined,{requestId,verified:false,items:1,bookingWeight:1},{requestId:id(99),verified:true,items:1,bookingWeight:1},{requestId,verified:true,items:1,bookingWeight:0},{requestId,verified:true,items:0,bookingWeight:1}]){
  const x=freezeBookingPayload({...payloadInput(),parcel},expected);assert.equal(x.state,'blocked');assert.equal(x.reason,'PARCEL_MEASUREMENT_REQUIRED');
 }
});
test('frozen UAT payload records actual pieces and weight rather than sale quantity',()=>{
 const x=freezeBookingPayload(payloadInput(),expected);assert.equal(x.state,'frozen_preview');const p=JSON.parse(x.payloadBody);assert.equal(p.items,1);assert.equal(p.bookingWeight,1.25);assert.equal(p.invoicePayment,'123.45');assert.equal(x.bookingAllowed,false);
});
