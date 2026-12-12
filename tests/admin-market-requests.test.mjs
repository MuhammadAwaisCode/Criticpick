import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readMarketPage, reviewMarket, transitions } from '../src/services/admin/market-requests.mjs';

const vendor='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', actor='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const account={id:actor,email_confirmed_at:'verified',profile:{id:actor,status:'active'},roles:['superadmin'],adminAuthorized:true};
const version='2026-12-11T12:00:00.000123+00:00';
const receipt={vendorId:vendor,marketCode:'GB',state:'approved',commerceEnabled:false};
const dbWith = response => ({rpc:async()=>response});
const queue={state:'requested',page:1};
function form(values={}) {
  const result=new FormData();
  for (const [k,v] of Object.entries({vendor,market:'GB',state:'requested',decision:'approved',reason:'Reviewed eligibility',version,...values})) result.set(k,v);
  return result;
}
for (const [name,user] of [['signed out',null],['vendor',{...account,roles:['vendor']}],['missing MFA',{...account,adminAuthorized:false,adminMfaRequired:true}]]) {
  test(name+' cannot list, read history or review',async()=>{
    let calls=0;
    const db={rpc(){calls++;}};
    for (const input of [queue,{...queue,vendor,market:'GB'}]) assert.equal((await readMarketPage(db,user,input)).ok,false);
    assert.equal((await reviewMarket(db,user,form())).ok,false);
    assert.equal(calls,0);
  });
}
test('rejects invalid input and self review before RPC',async()=>{
  let calls=0;
  for (const value of [{vendor:actor},{market:'XX'},{version:'today'},{reason:'  '},{reason:'x'.repeat(501)},{reason:'a\nb'},{state:'withdrawn'},{decision:'restore'}])
    assert.equal((await reviewMarket({rpc(){calls++;}},account,form(value))).ok,false);
  assert.equal(calls,0);
});
test('only the four foundation transitions are accepted with a locked database receipt',async()=>{
  assert.deepEqual(Object.entries(transitions).flatMap(([s,ds])=>ds.map(d=>[s,d])),[
    ['requested','approved'],['requested','rejected'],['approved','suspended'],['suspended','approved']]);
  for (const [state,decisions] of Object.entries(transitions)) for (const decision of decisions) {
    const db={async rpc(name,args){
      assert.equal(name,'cp_admin_market_review_v2');
      assert.deepEqual(args,{p_vendor:vendor,p_market:'GB',p_expected_state:state,p_decision:decision,p_reason:'Reviewed eligibility',p_expected_updated_at:version});
      return {data:{...receipt,state:decision}};
    }};
    assert.equal((await reviewMarket(db,account,form({state,decision}))).ok,true);
  }
});
test('duplicate submission keeps its original version and reports the database conflict',async()=>{
  let calls=0;
  const db={async rpc(_name,args){
    assert.equal(args.p_expected_updated_at,version);
    return ++calls===1 ? {data:receipt} : {error:{code:'40001'}};
  }};
  const original=form();
  assert.equal((await reviewMarket(db,account,original)).ok,true);
  assert.match((await reviewMarket(db,account,original)).error,/changed/);
  assert.equal(calls,2);
});
test('RPC errors, thrown errors and mismatched receipts never confirm a review',async()=>{
  for (const db of [dbWith({error:{code:'42501'},data:receipt}),dbWith({data:null}),dbWith({data:{...receipt,marketCode:'EU'}}),
    dbWith({data:{...receipt,commerceEnabled:true}}),{rpc(){throw Error();}}])
    assert.equal((await reviewMarket(db,account,form())).ok,false);
});
test('queue and history pagination preserve RPC field contracts',async()=>{
  const row={...receipt,state:'requested',updatedAt:version,marketName:'United Kingdom',storeName:null,storeSlug:null,currency:'GBP'};
  for (const history of [false,true]) {
    const expected=history?{id:actor,actorId:actor,previousState:'requested',decision:'approved',reason:'Reviewed',createdAt:version}:row;
    const db={async rpc(name,args){
      assert.equal(name,history?'cp_admin_market_history_v1':'cp_admin_market_queue_v1');
      assert.deepEqual(args,history?{p_vendor:vendor,p_market:'GB',p_offset:20,p_limit:20}:{p_state:'requested',p_offset:20,p_limit:20});
      return {data:{rows:[expected],hasMore:false}};
    }};
    assert.deepEqual(await readMarketPage(db,account,{...queue,page:2,...(history?{vendor,market:'GB'}:{})}),{ok:true,rows:[expected],hasMore:false});
  }
});
test('malformed pages, invalid filters and failed reads stay unavailable',async()=>{
  for (const response of [{data:{rows:[receipt],hasMore:false}},{data:{rows:[],hasMore:true}},{error:{}},{}])
    assert.equal((await readMarketPage(dbWith(response),account,queue)).ok,false);
  for (const input of [{page:0},{state:'pending'},{vendor:'bad'},{page:50002}])
    assert.equal((await readMarketPage(dbWith({data:{rows:[],hasMore:false}}),account,{...queue,...input})).ok,false);
});
test('migration serializes version check and delegates mutation before transaction end',()=>{
  const sql=readFileSync(new URL('../scripts/vendor-markets/04-admin-market-review-version.sql',import.meta.url),'utf8');
  assert.match(sql,/BEFORE UPDATE ON cp_market.vendor_access/i);
  assert.match(sql,/OLD.updated_at \+ interval '1 microsecond'/);
  assert.match(sql,/pg_advisory_xact_lock[\s\S]*updated_at=p_expected_updated_at[\s\S]*FOR UPDATE[\s\S]*IF NOT FOUND[\s\S]*RETURN public.cp_admin_market_review_v1/);
  assert.match(sql,/REVOKE EXECUTE ON FUNCTION public.cp_admin_market_review_v1\([^)]*\) FROM authenticated/);
});
