import test from 'node:test';
import assert from 'node:assert/strict';
import { warehousePage, readWarehousePage, warehousePhone, changeWarehouse, validSnapshot } from '../src/lib/vendor-warehouses.mjs';
import { storefrontMarket } from '../src/lib/storefront-market.mjs';

const owner = '80000000-0000-0000-0000-000000000001';
const row = { id: '80000000-0000-0000-0000-000000000002', vendor_id: owner, warehouse_name: 'Depot', city: 'Karachi', requested_markets: [], country_code: 'PK', is_active: true };

test('warehouse pages accept owned active and inactive records and an empty page', () => {
  for (const rows of [[], [row], [{ ...row, is_active: false }]]) assert.deepEqual(warehousePage(rows, owner), rows);
});
test('invalid, duplicate and foreign warehouse records fail the whole page', () => {
  for (const rows of [null, [null], [row,row], [{...row,vendor_id:row.id}], [{...row,country_code:'EU'}], [{...row,is_active:'false'}]]) assert.throws(() => warehousePage(rows,owner));
});
test('vendor mismatch prevents calling warehouse RPC', async () => {
  let called = false;
  await assert.rejects(readWarehousePage({auth:{getUser:async()=>({data:{user:{id:row.id}}})},rpc:()=>{called=true}},owner));
  assert.equal(called,false);
});
test('failed RPC never becomes an empty warehouse page', async () => {
  await assert.rejects(readWarehousePage({auth:{getUser:async()=>({data:{user:{id:owner}}})},rpc:async()=>({data:[],error:{code:'42501'}})},owner));
});
test('contact numbers are validated and normalized', () => {
  assert.equal(warehousePhone('0300 1234567'), '+923001234567');
  for (const value of [null,'123','contact: 03001234567']) assert.throws(()=>warehousePhone(value));
});
const domains = JSON.stringify({'shop.example':'PK','uk.example':'GB'});
test('configured storefronts resolve by exact approved hostname', () => {
  assert.equal(storefrontMarket('SHOP.EXAMPLE', domains),'PK');
  assert.equal(storefrontMarket('uk.example', domains),'GB');
  for (const host of ['shop.example.evil.test','shop.example:443','shop.example,uk.example',null]) assert.equal(storefrontMarket(host,domains),null);
});
test('invalid domain configuration fails closed and legacy deployment remains domestic', () => {
  for (const config of ['', '{}','[]','{"*.example":"PK"}','{"shop.example":"ZZ"}']) assert.equal(storefrontMarket('shop.example',config),null);
  assert.equal(storefrontMarket('localhost:3000',undefined),'PK');
});
test('warehouse RPC receipts confirm owner, revision, primary and requested changes', async()=>{
  const receipt={vendor_id:owner,warehouse:row,operation:'primary',revision:3,primary_id:row.id,replayed:false};
  const client=data=>({auth:{getUser:async()=>({data:{user:{id:owner}}})},rpc:async()=>({data})});
  assert.equal((await changeWarehouse(client(receipt),owner,'primary',row.id,2)).revision,3);
  for(const invalid of [{primary_id:null},{revision:2},{vendor_id:row.id},{operation:'edit'},{replayed:true},{warehouse:{...row,is_active:false}}]) {
    await assert.rejects(changeWarehouse(client({...receipt,...invalid}),owner,'primary',row.id,2));
  }
  const edit={...receipt,operation:'edit'};
  await assert.rejects(changeWarehouse(client(edit),owner,'edit',row.id,2,{requested_markets:['GB']}));
});
test('a stale primary reference or invalid destination makes a snapshot unavailable',()=>{
  const data={vendor_id:owner,revision:1,primary_id:row.id,primary:row,rows:[row]};
  assert.equal(validSnapshot(data,owner).primary.id,row.id);
  for(const invalid of [{primary:null},{primary:{...row,is_active:false}},{rows:[{...row,requested_markets:['ZZ']}]}]) assert.throws(()=>validSnapshot({...data,...invalid},owner));
});
