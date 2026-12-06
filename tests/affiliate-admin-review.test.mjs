import test from 'node:test';
import assert from 'node:assert/strict';
import { readAffiliateReview } from '../src/services/affiliate/admin-review.js';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const admin = { id: id(999), email_confirmed_at: '2026-01-01', profile: { id: id(999), status: 'active' }, roles: ['superadmin'], adminAuthorized: true };
const row = n => ({ id: id(n), full_name: 'Synthetic', status: 'pending', rank: 'Starter', created_at: '2026-01-01', secret: 'not returned' });
function db(data, error = null) {
  const calls = [];
  const q = { select(...a) { calls.push(['select', ...a]); return this; }, eq(...a) { calls.push(['eq', ...a]); return this; }, gt(...a) { calls.push(['gt', ...a]); return this; }, order(...a) { calls.push(['order', ...a]); return this; }, async limit(...a) { calls.push(['limit', ...a]); return { data, error }; } };
  return { calls, from(name) { calls.push(['from', name]); return q; } };
}
test('admin review denies missing MFA-backed authorization and other roles before query', async () => {
  for (const a of [null, {...admin,adminAuthorized:false}, {...admin,roles:['customer']}, {...admin,email_confirmed_at:null}, {...admin,profile:{id:id(1),status:'active'}}]) {
    const d = db([]); assert.equal((await readAffiliateReview(d,a)).ok,false); assert.equal(d.calls.length,0);
  }
});
test('invalid filters and cursors never query', async () => {
  for (const opts of [{status:'unknown'}, {status:['pending']}, {after:'bad'}, {after:[id(1)]}]) {
    const d = db([]); assert.equal((await readAffiliateReview(d,admin,opts)).ok,false); assert.equal(d.calls.length,0);
  }
});
test('reads only narrow columns with stable pagination and strips extra fields', async () => {
  const d = db(Array.from({length:51},(_,i)=>row(i+2)));
  const r = await readAffiliateReview(d,admin,{status:'pending',after:id(1)});
  assert.equal(r.ok,true); assert.equal(r.rows.length,50); assert.equal(r.next,id(51)); assert.equal('secret' in r.rows[0],false);
  assert.deepEqual(d.calls,[['from','affiliates'],['select','id,full_name,status,rank,created_at'],['eq','status','pending'],['gt','id',id(1)],['order','id',{ascending:true}],['limit',51]]);
});
test('errors, duplicate, stale, foreign status and malformed rows fail closed', async () => {
  for (const data of [null,[row(2),row(2)],[row(1)],[{...row(2),status:'approved'}],[{...row(2),id:'bad'}],Array.from({length:52},(_,i)=>row(i+2))]) assert.equal((await readAffiliateReview(db(data),admin,{status:'pending',after:id(1)})).ok,false);
  assert.equal((await readAffiliateReview(db([], {message:'private'}),admin)).ok,false);
  assert.equal((await readAffiliateReview({from(){throw Error('private');}},admin)).ok,false);
});
test('empty successful reads are distinct from unavailable and exact last page is not truncated', async () => {
  assert.deepEqual(await readAffiliateReview(db([]),admin),{ok:true,rows:[],next:null});
  const r = await readAffiliateReview(db(Array.from({length:50},(_,i)=>row(i+1))),admin); assert.equal(r.rows.length,50); assert.equal(r.next,null);
});
