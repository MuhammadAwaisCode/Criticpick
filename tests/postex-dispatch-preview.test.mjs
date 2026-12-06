import test from 'node:test';
import assert from 'node:assert/strict';
import {previewDispatchGroups,readDispatchPreview} from '../src/lib/postex-dispatch-preview.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const orderId=id(1), requestId=id(11);
const line=(n,v=20,w=30,subtotal='100.01')=>({itemId:id(n),orderId,vendorId:id(v),currency:'PKR',quantity:2,subtotal,itemStatus:'pending',inventoryState:'reserved',allocatedQuantity:0,requestId:id(n+9),requestCount:1,requestQuantity:2,requestVendorId:id(v),requestOrderId:orderId,warehouseId:id(w),warehouseVendorId:id(v),warehouseReady:true,mappingReady:true,vendorActive:true});
const fixture=()=>({requestId,orderId,currency:'PKR',paymentMethod:'cod',paymentStatus:'unpaid',orderStatus:'pending',orderEligible:true,bookingExists:false,pickupMode:'vendor',bookingEnabled:false,subtotal:'200.02',shipping:'0.00',tax:'0.00',discount:'0.00',total:'200.02',itemCount:2,lines:[line(2),line(3,21,31)]});
const preview=s=>previewDispatchGroups(s,requestId);
test('two vendors receive separate warehouse groups and exact unadjusted COD preview',()=>{
 const r=preview(fixture());assert.equal(r.state,'preview');assert.equal(r.bookingAllowed,false);assert.equal(r.allocationStatus,'unambiguous_preview');assert.deepEqual(r.groups.map(g=>g.codCandidate),['100.01','100.01']);
});
test('same vendor same warehouse groups lines; different warehouses never merge',()=>{
 const s=fixture();s.lines[1]=line(3);assert.equal(preview(s).groups.length,1);assert.equal(preview(s).groups[0].codCandidate,'200.02');s.lines[1]=line(3,20,31);assert.equal(preview(s).groups.length,2);
});
test('shipping tax or discounts across groups require allocation; one group can show full total',()=>{
 const s={...fixture(),shipping:'25.00',tax:'15.00',discount:'10.00',total:'230.02'};assert.equal(preview(s).allocationStatus,'allocation_required');assert.deepEqual(preview(s).groups.map(g=>g.codCandidate),[null,null]);s.lines[1]=line(3);assert.equal(preview(s).groups[0].codCandidate,'230.02');
 // Even offsetting adjustments cannot be silently apportioned.
 const t={...fixture(),shipping:'5.00',discount:'5.00'};assert.equal(preview(t).allocationStatus,'allocation_required');
});
test('invalid order currency, state, payment, pickup or prior booking block',()=>{
 for(const bad of [{currency:'USD'},{paymentStatus:'paid'},{paymentMethod:'card'},{orderStatus:'cancelled'},{orderEligible:false},{bookingExists:true},{pickupMode:'central'},{bookingEnabled:true},{requestId:id(999)}])assert.equal(preview({...fixture(),...bad}).state,'blocked');
});
test('incomplete, duplicate, foreign or already allocated items fail closed',()=>{
 for(const bad of [{itemCount:3},{itemCount:101},{lines:[line(2),line(2)]},{lines:[line(2),{...line(3),orderId:id(999)}]},{lines:[line(2),{...line(3),allocatedQuantity:1}]},{lines:[line(2),{...line(3),inventoryState:'consumed'}]},{lines:[line(2),{...line(3),quantity:0}]}])assert.equal(preview({...fixture(),...bad}).state,'blocked');
});
test('missing, duplicate, cross-vendor or invalid dispatch and warehouse fail closed',()=>{
 for(const bad of [{requestCount:0},{requestCount:2},{requestQuantity:1},{requestVendorId:id(999)},{requestOrderId:id(999)},{warehouseVendorId:id(999)},{requestId:requestId},{warehouseReady:false},{mappingReady:false},{vendorActive:false}]){const s=fixture();s.lines[1]={...s.lines[1],...bad};assert.equal(preview(s).reason,'DISPATCH_NOT_READY');}
});
test('exact decimal checks reject malformed, inconsistent and overflowing amounts',()=>{
 for(const bad of [{total:'200.03'},{shipping:'-1.00'},{discount:'201.00'},{total:200.02},{subtotal:'200.020'},{subtotal:'90071992547410.00',total:'90071992547410.00'}])assert.equal(preview({...fixture(),...bad}).reason,'TOTAL_MISMATCH');
 const s=fixture();s.lines[0].subtotal='100.02';assert.equal(preview(s).reason,'TOTAL_MISMATCH');
});
test('stable group output strips private database fields and never emits a booking payload',()=>{
 const s=fixture();s.lines[0].customerPhone='private';s.lines[0].pickupCode='secret';const r=preview(s);s.lines.reverse();assert.deepEqual(preview(s),r);assert.equal(JSON.stringify(r).includes('private'),false);assert.equal(JSON.stringify(r).includes('secret'),false);assert.equal(r.payload,undefined);
});
test('request identity and MFA-backed admin are checked before narrow snapshot RPC',async()=>{
 const calls=[];const db={rpc:async(name,args)=>{calls.push([name,args]);return {data:name==='is_superadmin'?true:fixture(),error:null};}};
 assert.equal((await readDispatchPreview(db,'invalid')).state,'blocked');assert.equal(calls.length,0);
 assert.equal((await readDispatchPreview(db,requestId)).state,'preview');assert.deepEqual(calls,[['is_superadmin',undefined],['cp_admin_postex_dispatch_preview',{p_request:requestId}]]);
 let denied=0;assert.equal((await readDispatchPreview({rpc:async()=>{denied++;return {data:false};}},requestId)).state,'blocked');assert.equal(denied,1);
});
test('unavailable and malformed snapshot results cannot fabricate groups',async()=>{
 for(const reply of [{error:{message:'private'}},{data:{...fixture(),requestId:id(999)}},{data:null}]){
  const r=await readDispatchPreview({rpc:async n=>n==='is_superadmin'?{data:true}:reply},requestId);assert.equal(r.state,'blocked');assert.equal(r.groups,undefined);assert.equal(JSON.stringify(r).includes('private'),false);
 }
});
