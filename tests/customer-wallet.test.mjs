import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {walletStatement,readWalletStatement} from '../src/services/wallet/statement.js';
const source=await readFile(new URL('../src/services/wallet/policy.js',import.meta.url),'utf8');
assert.match(source,/^import 'server-only';/);
const {WALLET_POLICY:policy,redemptionCeiling,vendorCashbackCeiling}=await import('data:text/javascript;base64,'+Buffer.from(source.replace(/^import 'server-only';/,'')).toString('base64'));
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const day=86400000, now=Date.parse('2026-12-06T00:00:00.000Z'), iso=n=>new Date(n).toISOString();
const user={id:id(1),email_confirmed_at:'2026-01-01',profile:{id:id(1),status:'active'},roles:['customer']};
const ref='abcdefghijklmnopqrst',env={CUSTOMER_WALLET_STAGING_ENABLED:'true',CUSTOMER_CHECKOUT_STAGING_ENABLED:'true',CUSTOMER_CHECKOUT_STAGING_REF:ref,NEXT_PUBLIC_SUPABASE_URL:`https://${ref}.supabase.co`};
const row={id:id(2),customer_id:user.id,currency:'PKR',order_id:id(100),created_at:iso(now-10*day),delivered_at:iso(now-9*day),activated_at:iso(now-day),expires_at:iso(now+44*day),status:'active',earned_minor:50000,remaining_minor:40000,used_minor:10000,expired_minor:0,reversed_minor:0};
const zero={available:0,pending:0,held:0,used:0,expired:0,reversed:0};
const snapshot={customer_id:user.id,currency:'PKR',complete_summary:true,as_of:iso(now),totals:{...zero,available:40000,used:10000},next_expiry_at:row.expires_at,lots:[row]};
const parse=(s=snapshot,after=null)=>walletStatement(s,user.id,after,policy,now);
const replace=r=>({...snapshot,lots:[{...row,...r}]});
const never={rpc(){assert.fail('unexpected RPC');}};
const respond=data=>({rpc:async()=>({data})});

test('wallet reads are disabled by default and production or mismatched staging cannot call RPC',async()=>{
 for(const e of [{},null,{...env,CUSTOMER_WALLET_STAGING_ENABLED:'false'},{...env,CUSTOMER_CHECKOUT_STAGING_REF:'wrong'},{...env,NEXT_PUBLIC_SUPABASE_URL:'https://tyalwttsquvgccpxqkeo.supabase.co',CUSTOMER_CHECKOUT_STAGING_REF:'tyalwttsquvgccpxqkeo'}])assert.equal((await readWalletStatement(never,user,null,e,policy)).success,false);
});
test('wallet reads require verified active customer and valid cursor before RPC',async()=>{
 for(const a of [null,{...user,roles:['vendor']},{...user,email_confirmed_at:null},{...user,profile:{...user.profile,id:id(99)}},{...user,profile:{...user.profile,status:'suspended'}}])assert.equal((await readWalletStatement(never,a,null,env,policy)).success,false);
 assert.equal((await readWalletStatement(never,user,'bad',env,policy)).success,false);
});
test('session-scoped read has no caller customer identity or money fields and strips private fields',async()=>{
 const db={rpc:async(name,args)=>{assert.equal(name,'cp_customer_wallet_statement_v1');assert.deepEqual(args,{p_after:null});return {data:{...snapshot,secret:'private',lots:[{...row,bank:'private'}]}};}};
 const r=await readWalletStatement(db,user,null,env,policy,()=>now);assert.equal(r.success,true);assert.equal(r.statement.totals.available,40000);assert.equal(r.statement.rows[0].used,10000);assert.equal(r.statement.secret,undefined);assert.equal(r.statement.rows[0].bank,undefined);assert.equal(r.statement.rows[0].customer_id,undefined);
});
test('foreign or unconfirmed snapshot and missing RPC never appear as zero balance',async()=>{
 for(const s of [null,[],{...snapshot,customer_id:id(99)},{...snapshot,currency:'USD'},{...snapshot,complete_summary:false},replace({customer_id:id(99)}),replace({currency:'USD'})])assert.equal((await readWalletStatement(respond(s),user,null,env,policy,()=>now)).success,false);
 for(const db of [{rpc:async()=>({error:{message:'private'}})},{rpc:async()=>{throw new Error('private');}}])assert.deepEqual(await readWalletStatement(db,user,null,env,policy,()=>now),{success:false,error:'Wallet records could not be verified.'});
 const empty=parse({...snapshot,lots:[],totals:zero,next_expiry_at:null});assert.deepEqual(empty.totals,zero);
});
test('recorded activation must follow the complete return window and exact 45-day expiry',()=>{
 for(const r of [{activated_at:iso(now-2*day),expires_at:iso(now+43*day)},{expires_at:iso(now+45*day)},{activated_at:null},{delivered_at:null},{delivered_at:iso(now-11*day)},{expires_at:'2027-02-30T00:00:00.000Z'}])assert.equal(parse(replace(r)),null);
 assert.equal(parse({...snapshot,as_of:iso(now-120001)}),null);assert.equal(parse({...snapshot,as_of:iso(now+1)}),null);
 const old={...row,created_at:iso(now-60*day),delivered_at:iso(now-54*day),activated_at:iso(now-45*day),expires_at:iso(now)};
 assert.equal(parse({...snapshot,lots:[old],next_expiry_at:old.expires_at}),null);
});
test('pending and held rewards do not increase available balance',()=>{
 const pending={...row,status:'pending',delivered_at:null,activated_at:null,expires_at:null,remaining_minor:50000,used_minor:0};
 const held={...row,id:id(3),status:'held'};
 const data=parse({...snapshot,lots:[pending,held],totals:{...zero,pending:50000,held:40000,used:10000},next_expiry_at:null});
 assert.equal(data.totals.available,0);assert.equal(data.rows.length,2);assert.equal(parse({...snapshot,lots:[pending]}),null);
});
test('used, expired and reversed amounts reconcile exactly and never become available',()=>{
 const expired={...row,status:'expired',created_at:iso(now-60*day),delivered_at:iso(now-54*day),activated_at:iso(now-45*day),expires_at:iso(now),remaining_minor:0,expired_minor:40000};
 const used={...row,id:id(3),status:'used',remaining_minor:0,used_minor:50000};
 const reversed={...row,id:id(4),status:'reversed',remaining_minor:0,reversed_minor:40000};
 const data=parse({...snapshot,lots:[expired,used,reversed],totals:{...zero,used:70000,expired:40000,reversed:40000},next_expiry_at:null});assert.equal(data.totals.available,0);
 for(const r of [{remaining_minor:1},{earned_minor:1},{used_minor:-1},{used_minor:'10000'},{status:'used'},{status:'expired'},{status:'reversed'}])assert.equal(parse(replace(r)),null);
 assert.equal(parse({...snapshot,lots:[{...expired,expires_at:iso(now+1)}]}),null);
});
test('wallet summary totals and earliest expiry must agree with complete rows, no overflow or fabricated balances',()=>{
 for(const s of [{...snapshot,totals:{...snapshot.totals,available:40001}},{...snapshot,totals:{...snapshot.totals,available:Number.MAX_SAFE_INTEGER}},{...snapshot,next_expiry_at:iso(now+43*day)},{...snapshot,next_expiry_at:null},{...snapshot,totals:{...snapshot.totals,used:10001}},{...snapshot,totals:{...snapshot.totals,used:1.5}}])assert.equal(parse(s),null);
});
test('bounded stable cursor rejects duplicates, reversed order, foreign rows and oversized pages',()=>{
 const lots=Array.from({length:51},(_,i)=>({...row,id:id(i+2)}));
 const totals={...zero,available:51*40000,used:51*10000};
 const data={...snapshot,lots,totals};assert.equal(parse(data).rows.length,50);assert.equal(parse(data).next,id(51));
 assert.equal(parse({...data,lots:[lots[50]]},id(51)).next,null);
 for(const invalidLots of [[row,row],[lots[1],lots[0]],[...lots,{...row,id:id(53)}],[...lots.slice(0,50),{...lots[50],customer_id:id(99)}]])assert.equal(parse({...data,lots:invalidLots}),null);
 assert.equal(parse(data,id(2)),null);
});
test('existing redemption ceiling uses exact minor units, minimum PKR 2500 and max PKR 500',()=>{
 const args={currency:'PKR',subtotal:250000,activeBalance:80000,eligiblePayable:250000};
 assert.equal(redemptionCeiling(args),50000);assert.equal(redemptionCeiling({...args,subtotal:249999}),0);assert.equal(redemptionCeiling({...args,activeBalance:12345}),12345);assert.equal(redemptionCeiling({...args,eligiblePayable:10000}),10000);assert.equal(redemptionCeiling({...args,currency:'USD'}),null);assert.equal(redemptionCeiling({...args,activeBalance:1.1}),null);
});
test('existing vendor promotion budget cannot overspend 40 percent of commission or PKR 250 cap',()=>{
 const args={currency:'PKR',commission:100000,couponCost:5000,partnerCost:10000};
 assert.equal(vendorCashbackCeiling(args),25000);assert.equal(vendorCashbackCeiling({...args,commission:50000}),5000);assert.equal(vendorCashbackCeiling({...args,couponCost:40001}),null);assert.equal(vendorCashbackCeiling({...args,commission:0}),null);assert.equal(vendorCashbackCeiling({...args,partnerCost:-1}),null);
});
