import test from 'node:test';
import assert from 'node:assert/strict';
import {ownedPage,attachInventory,storeParams,storeSnapshot} from '../src/services/vendor/catalogue.js';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const owner=id(100), other=id(101);
const product=n=>({id:id(n),vendor_id:owner,currency:'PKR',title:'Product',is_approved:false});
const inventory=n=>({product_id:id(n),stock:10,reserved_quantity:3,low_stock_threshold:2});
const settings={revision:1,display_name:'Shop',tagline:'Local',description:'Text',support_email:'help@example.com',support_phone:'+923001234567'};
test('vendor catalogue uses bounded lookahead, stable cursor and strips ownership fields',()=>{
 const rows=Array.from({length:51},(_,i)=>product(i+1)); const result=ownedPage(rows,owner);
 assert.equal(result.products.length,50);assert.equal(result.next,id(50));assert.equal(result.products[0].vendor_id,undefined);assert.equal(result.products[0].currency,undefined);
 assert.deepEqual(ownedPage([],owner),{products:[],next:null});
});
test('foreign vendor, wrong currency, duplicate, reversed, stale or oversized product page is rejected',()=>{
 for(const rows of [[{...product(1),vendor_id:other}],[{...product(1),currency:'USD'}],[product(1),product(1)],[product(2),product(1)],Array.from({length:52},(_,i)=>product(i+1))]) assert.throws(()=>ownedPage(rows,owner));
 assert.throws(()=>ownedPage([product(1)],owner,id(1)));
});
test('inventory preserves reservations and distinguishes missing records from zero stock',()=>{
 const rows=attachInventory([product(1),product(2)],[inventory(1)]);
 assert.equal(rows[0].inventory.available_quantity,7);assert.equal(rows[1].inventory.inventory_exists,false);assert.equal(rows[1].inventory.stock,null);
});
test('foreign, duplicated and invalid inventory cannot appear as available stock',()=>{
 for(const rows of [[inventory(2)],[inventory(1),inventory(1)],[{...inventory(1),reserved_quantity:11}],[{...inventory(1),stock:'10'}]]) assert.throws(()=>attachInventory([product(1)],rows));
});
test('store settings allowlist excludes role, vendor identity, assets and market changes',()=>{
 const params=storeParams({...settings,role:'superadmin',vendor_id:other,primary_currency:'USD'});
 assert.deepEqual(Object.keys(params).sort(),['p_revision','p_display_name','p_tagline','p_description','p_support_email','p_support_phone'].sort());
 assert.equal(params.p_display_name,'Shop');
});
test('invalid revision, malformed contacts and control characters fail validation',()=>{
 for(const patch of [{revision:-1},{revision:1.2},{support_phone:'0300'},{support_email:'x'},{display_name:'a'},{tagline:'a\nb'},{description:'x\u0000'}]) assert.throws(()=>storeParams({...settings,...patch}));
});
test('store save requires exact revision and confirmed field values, strips unrelated data',()=>{
 const params=storeParams(settings); const saved={...settings,revision:2,private_field:'hidden'};
 assert.deepEqual(storeSnapshot(saved,params),{...settings,revision:2});
 assert.throws(()=>storeSnapshot({...saved,revision:1},params));assert.throws(()=>storeSnapshot({...saved,display_name:'Other'},params));assert.throws(()=>storeSnapshot({revision:2},params));
});
