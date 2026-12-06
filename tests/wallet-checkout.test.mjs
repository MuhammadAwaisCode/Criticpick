import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {checkoutIntent,quoteOrder,placeOrder,walletCheckoutEnabled} from '../src/services/customer/checkout.js';
import {checkoutConfirmation} from '../src/services/orders/order-intent.js';
const policySource=await readFile(new URL('../src/services/wallet/policy.js',import.meta.url),'utf8');
const {redemptionCeiling}=await import('data:text/javascript;base64,'+Buffer.from(policySource.replace(/^import 'server-only';/,'')).toString('base64'));
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const account={id:id(1),email_confirmed_at:'2026-01-01',profile:{id:id(1),status:'active'},roles:['customer']};
const ref='abcdefghijklmnopqrst',env={CUSTOMER_CHECKOUT_STAGING_ENABLED:'true',CUSTOMER_WALLET_STAGING_ENABLED:'true',CUSTOMER_WALLET_REDEMPTION_STAGING_ENABLED:'true',CUSTOMER_CHECKOUT_STAGING_REF:ref,NEXT_PUBLIC_SUPABASE_URL:`https://${ref}.supabase.co`};
const now=Date.parse('2026-12-06T00:00:00Z');
const input={idempotencyKey:id(2),addressId:id(3),paymentMethod:'cod',lines:[{productId:id(4),quantity:2}],coupon:'SAVE',useWallet:true};
const quote={customer_id:id(1),request_id:id(2),address_id:id(3),currency:'PKR',payment_method:'cod',coupon:'SAVE',quote_id:id(5),expires_at:new Date(now+60000).toISOString(),lines:[{product_id:id(4),quantity:2,unit_price_minor:150000,vendor_id:id(6)}],subtotal_minor:300000,shipping_minor:5000,discount_minor:10000,total_minor:295000,wallet_available_minor:80000,wallet_debit_minor:50000,cod_due_minor:245000};
const confirm={quoteId:id(5),idempotencyKey:id(2),totalMinor:245000,walletDebitMinor:50000};
const receipt={customer_id:id(1),quote_id:id(5),request_id:id(2),total_minor:295000,cod_due_minor:245000,wallet_debit_minor:50000,wallet_transaction_id:id(8),currency:'PKR',payment_method:'cod',payment_status:'unpaid',status:'placed',order_id:id(7)};
const respond=data=>({rpc:async()=>({data})});
let calls=0;const never={rpc(){calls++;throw Error('unexpected');}};
const getQuote=(db=respond(quote),i=input,e=env,a=account)=>quoteOrder(db,a,i,e,now,redemptionCeiling);
const place=(db=respond(receipt),i=confirm,e=env,a=account)=>placeOrder(db,a,i,null,e);
test('wallet checkout needs all explicit staging flags and refuses known production',async()=>{
 for(const e of [{},{...env,CUSTOMER_WALLET_STAGING_ENABLED:'false'},{...env,CUSTOMER_WALLET_REDEMPTION_STAGING_ENABLED:'false'},{...env,CUSTOMER_CHECKOUT_STAGING_REF:'wrong'},{...env,CUSTOMER_CHECKOUT_STAGING_REF:'tyalwttsquvgccpxqkeo',NEXT_PUBLIC_SUPABASE_URL:'https://tyalwttsquvgccpxqkeo.supabase.co'}]){
  assert.equal(walletCheckoutEnabled(e),false);assert.equal((await getQuote(never,input,e)).code,'unavailable');assert.equal((await place(never,confirm,e)).code,'unavailable');
 }assert.equal(calls,0);
});
test('wallet quote is opt-in boolean only, never browser-supplied balance or debit',async()=>{
 for(const i of [{...input,useWallet:false},{...input,useWallet:'true'},{...input,walletDebitMinor:50000},{...input,customer_id:id(9)},{...input,activeBalance:80000}]){assert.equal(checkoutIntent(i),null);assert.equal((await getQuote(never,i)).code,'invalid');}
 assert.equal((await getQuote(never,input,env,null)).code,'denied');assert.equal(calls,0);
});
test('wallet quote calls only dedicated RPC with no caller money or identity and computes exact COD due',async()=>{
 const db={rpc:async(name,args)=>{assert.equal(name,'cp_customer_checkout_wallet_quote_v1');assert.deepEqual(args,{p_request_id:id(2),p_address_id:id(3),p_lines:input.lines,p_coupon:'SAVE'});return {data:{...quote,secret:'hidden'}};}};
 const r=await getQuote(db);assert.equal(r.ok,true);assert.equal(r.quote.walletDebitMinor,50000);assert.equal(r.quote.totalMinor,245000);assert.equal(r.quote.wallet_available_minor,undefined);assert.equal(r.quote.secret,undefined);
});
test('wallet quote rejects excess, insufficient, zero, malformed and unbalanced credit',async()=>{
 for(const changes of [{wallet_available_minor:49999},{wallet_available_minor:'80000'},{wallet_debit_minor:50001},{wallet_debit_minor:49999},{wallet_debit_minor:0},{cod_due_minor:245001},{customer_id:id(99)},{total_minor:245000},{expires_at:new Date(now).toISOString()}])assert.equal((await getQuote(respond({...quote,...changes}))).code,'unconfirmed');
 const smaller={...quote,lines:[{...quote.lines[0],unit_price_minor:100000}],subtotal_minor:200000,total_minor:195000,cod_due_minor:145000};assert.equal((await getQuote(respond(smaller))).code,'unconfirmed');
 const limited={...quote,wallet_available_minor:20000,wallet_debit_minor:20000,cod_due_minor:275000};assert.equal((await getQuote(respond(limited))).quote.walletDebitMinor,20000);
});
test('wallet confirmation persists expected debit without accepting arbitrary fields or unsafe amounts',async()=>{
 assert.equal(checkoutConfirmation(confirm),true);
 for(const i of [{...confirm,walletDebitMinor:0},{...confirm,walletDebitMinor:50001},{...confirm,walletDebitMinor:'50000'},{...confirm,totalMinor:Number.MAX_SAFE_INTEGER},{...confirm,customerId:id(1)}]){assert.equal(checkoutConfirmation(i),false);assert.equal((await place(never,i)).code,'invalid');}assert.equal(calls,0);
});
test('wallet placement sends exact expected gross, debit, and COD due and accepts matching committed receipt',async()=>{
 const db={rpc:async(name,args)=>{assert.equal(name,'cp_customer_checkout_wallet_place_v1');assert.deepEqual(args,{p_quote_id:id(5),p_request_id:id(2),p_expected_total_minor:295000,p_referral_hash:null,p_expected_wallet_debit_minor:50000,p_expected_cod_due_minor:245000});return {data:receipt};}};
 assert.deepEqual(await place(db),{ok:true,orderId:id(7),walletDebitMinor:50000});
});
test('wallet placement never reports success for missing debit, wrong totals or paid claims',async()=>{
 for(const changes of [{wallet_transaction_id:null},{wallet_transaction_id:'bad'},{wallet_debit_minor:0},{wallet_debit_minor:1},{cod_due_minor:0},{total_minor:245000},{customer_id:id(99)},{payment_status:'paid'},{request_id:id(99)}])assert.equal((await place(respond({...receipt,...changes}))).code,'unconfirmed');
 assert.equal((await place({rpc:async()=>{throw Error('lost response');}})).code,'unconfirmed');
});
test('wallet recovery requires explicit terminal no-order no-debit receipt; no downgrade to ordinary COD',async()=>{
 const terminal={...receipt,status:'not_placed',terminal:true,order_id:null,payment_status:null,wallet_debit_minor:0,wallet_transaction_id:null};assert.equal((await place(respond(terminal))).code,'not_placed');
 for(const changes of [{wallet_debit_minor:50000},{wallet_transaction_id:id(8)},{terminal:false},{order_id:id(7)}])assert.equal((await place(respond({...terminal,...changes}))).code,'unconfirmed');
 const {useWallet,...ordinary}=input;assert.equal((await getQuote(respond(quote),ordinary)).code,'unconfirmed');
 const {walletDebitMinor,...ordinaryConfirm}=confirm;assert.equal((await place(respond({...receipt,total_minor:ordinaryConfirm.totalMinor}),ordinaryConfirm)).code,'unconfirmed');
});
