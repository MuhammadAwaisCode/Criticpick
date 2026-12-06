import test from 'node:test';
import assert from 'node:assert/strict';
import { applicationEnabled, eligibleApplicant, submitApplication } from '../src/services/affiliate/application.js';
const id = '12345678-1234-1234-1234-123456789abc';
const ref = 'abcdefghijklmnopqrst';
const env = { AFFILIATE_APPLICATION_STAGING_ENABLED: 'true', AFFILIATE_APPLICATION_STAGING_REF: ref, NEXT_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co` };
const user = { id, email_confirmed_at: '2026-01-01', profile: { id, status: 'active' }, roles: ['customer'], user_metadata: { registration_intent: 'affiliate' } };
const form = (code = '', terms = 'accepted') => new Map([['sponsorCode',code],['terms',terms],['role','superadmin'],['status','approved'],['affiliateId','foreign']]);
const never = { rpc() { assert.fail('Unexpected write'); } };
test('application submission disabled by default, known production and staging mismatch', async () => {
  for (const e of [{}, {...env,AFFILIATE_APPLICATION_STAGING_REF:'different'}, {...env,AFFILIATE_APPLICATION_STAGING_REF:'tyalwttsquvgccpxqkeo',NEXT_PUBLIC_SUPABASE_URL:'https://tyalwttsquvgccpxqkeo.supabase.co'}, {...env,NEXT_PUBLIC_SUPABASE_URL:'https://evil.example'}]) {
    assert.equal(applicationEnabled(e), false);
    assert.equal(await submitApplication(never,user,form(),e),'unavailable');
  }
});
test('only confirmed active applicants with eligible membership can submit', async () => {
  for (const actor of [null,{...user,email_confirmed_at:null},{...user,profile:{id:'other',status:'active'}},{...user,profile:{id,status:'suspended'}},{...user,roles:['superadmin','customer']},{...user,roles:['affiliate','customer']},{...user,user_metadata:{}}]) {
    assert.equal(eligibleApplicant(actor),false);
    assert.equal(await submitApplication(never,actor,form(),env),'denied');
  }
  assert.equal(eligibleApplicant({...user,roles:['customer','vendor']}),true);
});
test('invalid sponsor codes and missing consent never call provisioning', async () => {
  for(const f of [form('https://evil.example'),form('a\nb'),form('a'.repeat(129)),form('',null),form({},'accepted')]) assert.equal(await submitApplication(never,user,f,env),'invalid');
});
test('application uses only narrow session RPC, never caller role, identity or approval fields', async () => {
  for (const code of ['', ' ABC_123 ']) {
    const db = { async rpc(name,params) { assert.equal(name,'cp_submit_affiliate_application_v1'); assert.deepEqual(params,{p_sponsor_code:code.trim()||null,p_terms_accepted:true}); return {data:{id,status:'pending',sponsor_bound:!!code.trim()}}; }};
    assert.equal(await submitApplication(db,user,form(code),env),'recorded');
  }
});
test('foreign, approved, malformed and mismatched sponsor receipts fail closed', async () => {
  for (const data of [null,{id:'foreign',status:'pending',sponsor_bound:true},{id,status:'approved',sponsor_bound:true},{id,status:'pending',sponsor_bound:false},{id,status:'pending',sponsor_bound:'true'}]) assert.equal(await submitApplication({rpc:async()=>({data})},user,form('ABC'),env),'unconfirmed');
  assert.equal(await submitApplication({rpc:async()=>({error:{message:'private'}})},user,form(),env),'unconfirmed');
  assert.equal(await submitApplication({rpc:async()=>{throw Error('private');}},user,form(),env),'unconfirmed');
});
