import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedDecisions, decideAffiliate, readDecisionSnapshots } from '../src/services/affiliate/admin-decision.js';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const admin = { id:id(1), email_confirmed_at:'2026-01-01', profile:{id:id(1),status:'active'}, roles:['superadmin'],adminAuthorized:true };
const ref='abcdefghijklmnopqrst';
const env={AFFILIATE_APPLICATION_STAGING_ENABLED:'true',AFFILIATE_APPLICATION_STAGING_REF:ref,NEXT_PUBLIC_SUPABASE_URL:`https://${ref}.supabase.co`};
const f=(over={})=>new Map(Object.entries({affiliateId:id(2),revision:id(3),requestId:id(4),status:'pending',decision:'approve',reason:'Valid application',role:'superadmin',actorId:id(9),...over}));
const never={rpc(){assert.fail('unexpected RPC');}};
const receipt={affiliate_id:id(2),actor_id:id(1),request_id:id(4),previous_status:'pending',status:'approved',action:'approve',role_present:true,audit_id:id(5)};
test('decisions allow only explicit transitions and require activation evidence',()=>{
 assert.deepEqual(allowedDecisions('pending',true),['approve','reject']); assert.deepEqual(allowedDecisions('pending',false),['reject']);
 assert.deepEqual(allowedDecisions('approved',false),['suspend']); assert.deepEqual(allowedDecisions('suspended',true),['reactivate']);
 for(const status of ['rejected','unknown','__proto__','constructor']) assert.deepEqual(allowedDecisions(status,true),[]);
});
test('production, unknown environment and wrong assurance deny before RPC',async()=>{
 for(const e of [{},{...env,NEXT_PUBLIC_SUPABASE_URL:'https://tyalwttsquvgccpxqkeo.supabase.co',AFFILIATE_APPLICATION_STAGING_REF:'tyalwttsquvgccpxqkeo'}]) assert.equal((await decideAffiliate(never,admin,f(),e)).code,'unavailable');
 for(const a of [null,{...admin,adminAuthorized:false},{...admin,roles:['customer']},{...admin,email_confirmed_at:null}]) assert.equal((await decideAffiliate(never,a,f(),env)).code,'denied');
});
test('invalid requests and self decisions never call the RPC',async()=>{
 for(const over of [{affiliateId:id(1)},{affiliateId:'bad'},{revision:'bad'},{requestId:'bad'},{status:'approved'},{decision:'constructor'},{reason:'  '},{reason:'x'.repeat(501)},{reason:'abc\nxyz'}]) assert.equal((await decideAffiliate(never,admin,f(over),env)).code,'invalid');
});
test('approve, reject, suspend and reactivate use a narrow RPC and exact receipts',async()=>{
 for(const [status,decision,next] of [['pending','approve','approved'],['pending','reject','rejected'],['approved','suspend','suspended'],['suspended','reactivate','approved']]){
  const db={rpc:async(name,args)=>{assert.equal(name,'cp_decide_affiliate_v1');assert.deepEqual(args,{p_affiliate_id:id(2),p_expected_status:status,p_expected_revision:id(3),p_request_id:id(4),p_action:decision,p_reason:'Valid application'});return {data:{...receipt,previous_status:status,action:decision,status:next,role_present:next==='approved'}};}};
  assert.deepEqual(await decideAffiliate(db,admin,f({status,decision}),env),{ok:true,code:'recorded',status:next});
 }
});
test('malformed, foreign, mismatched and uncertain receipts never report success',async()=>{
 for(const changes of [{affiliate_id:id(9)},{actor_id:id(9)},{request_id:id(9)},{previous_status:'approved'},{action:'reject'},{status:'rejected'},{role_present:false},{audit_id:id(3)},{audit_id:'bad'}]) assert.equal((await decideAffiliate({rpc:async()=>({data:{...receipt,...changes}})},admin,f(),env)).code,'unconfirmed');
 for(const db of [{rpc:async()=>({error:{message:'private'}})},{rpc:async()=>{throw Error('private');}}]) assert.equal((await decideAffiliate(db,admin,f(),env)).code,'unconfirmed');
});
test('snapshots bind every row, revision and server readiness before showing actions',async()=>{
 const rows=[{id:id(2),status:'pending'}]; const r={id:id(2),status:'pending',revision:id(3),activation_ready:false,last_decision:null};
 const db={rpc:async(name,args)=>{assert.equal(name,'cp_affiliate_admin_snapshots_v1');assert.deepEqual(args,{p_ids:[id(2)]});return {data:[r]};}};
 assert.deepEqual((await readDecisionSnapshots(db,admin,rows,env)).get(id(2)).actions,['reject']);
 for(const data of [null,[],[r,r],[{...r,id:id(9)}],[{...r,status:'approved'}],[{...r,revision:'bad'}],[{...r,activation_ready:'true'}]]) assert.equal(await readDecisionSnapshots({rpc:async()=>({data})},admin,rows,env),null);
 assert.equal(await readDecisionSnapshots(never,admin,rows,{}),null);
 assert.equal(await readDecisionSnapshots(never,{...admin,adminAuthorized:false},rows,env),null);
});
