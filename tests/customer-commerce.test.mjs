import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutEnabled, checkoutIntent, quoteOrder, placeOrder } from '../src/services/customer/checkout.js';
import { checkoutConfirmation,calculateOrderSubtotal } from '../src/services/orders/order-intent.js';
import { normalizeAddress,saveAddress,defaultAddress,saveWishlist,requestCancellation } from '../src/services/customer/mutations.js';
import { addDraft,restoreCart,cartScope } from '../src/lib/cart-draft.js';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const account={id:id(1),email_confirmed_at:'2026-01-01',profile:{id:id(1),status:'active'},roles:['customer']};
const ref='abcdefghijklmnopqrst',env={CUSTOMER_CHECKOUT_STAGING_ENABLED:'true',CUSTOMER_CHECKOUT_STAGING_REF:ref,NEXT_PUBLIC_SUPABASE_URL:`https://${ref}.supabase.co`};
const now=Date.parse('2026-12-05T00:00:00Z');
const intent={idempotencyKey:id(2),addressId:id(3),paymentMethod:'cod',lines:[{productId:id(4),quantity:2}],coupon:'SAVE'};
const quote={customer_id:id(1),request_id:id(2),address_id:id(3),currency:'PKR',payment_method:'cod',coupon:'SAVE',quote_id:id(5),expires_at:new Date(now+60000).toISOString(),lines:[{product_id:id(4),quantity:2,unit_price_minor:10000,vendor_id:id(6)}],subtotal_minor:20000,shipping_minor:5000,discount_minor:1000,total_minor:24000};
const confirm={quoteId:id(5),idempotencyKey:id(2),totalMinor:24000};
const receipt={customer_id:id(1),quote_id:id(5),request_id:id(2),total_minor:24000,currency:'PKR',payment_method:'cod',payment_status:'unpaid',status:'placed',order_id:id(7)};
const never={rpc(){assert.fail('unexpected database call');}};
const respond=data=>({rpc:async()=>({data})});
const addr={name:'Customer',street:'Street 1',city:'Lahore',state:'Punjab',postal:'54000',phone:'+923001234567'};
const addressRow={...addr,country_label:'Pakistan',user_id:id(1),id:id(3),is_default:true};
test('B03 environment gate blocks production, absent and mismatched staging',()=>{
 assert.equal(checkoutEnabled(env),true);
 for(const e of [{},null,{...env,CUSTOMER_CHECKOUT_STAGING_REF:'other'},{...env,NEXT_PUBLIC_SUPABASE_URL:'https://tyalwttsquvgccpxqkeo.supabase.co',CUSTOMER_CHECKOUT_STAGING_REF:'tyalwttsquvgccpxqkeo'}])assert.equal(checkoutEnabled(e),false);
});
test('quote and placement deny inactive or foreign role before RPC',async()=>{
 for(const a of [null,{...account,roles:['vendor']},{...account,email_confirmed_at:null},{...account,profile:{...account.profile,id:id(9)}}]){
 assert.equal((await quoteOrder(never,a,intent,env,now)).code,'denied');assert.equal((await placeOrder(never,a,confirm,null,env)).code,'denied');}
 assert.equal((await quoteOrder(never,account,intent,{},now)).code,'unavailable');
});
test('strict intent refuses browser money, foreign fields, online methods and duplicates',()=>{
 for(const i of [{...intent,price:1},{...intent,customerId:id(8)},{...intent,paymentMethod:'card'},{...intent,paymentMethod:'wallet'},{...intent,coupon:'bad code'},{...intent,coupon:'SAVE\n'},{...intent,addressId:id(3)+'\n'},{...intent,lines:[...intent.lines,...intent.lines]},{...intent,lines:[{productId:id(4),quantity:100}]},{...intent,idempotencyKey:'bad'}])assert.equal(checkoutIntent(i),null);
 assert.equal(checkoutIntent({...intent,coupon:''}).coupon,null);
});
test('quote RPC gets only canonical identity-free request and returns exact monetary evidence',async()=>{
 const db={rpc:async(name,args)=>{assert.equal(name,'cp_customer_checkout_quote_v1');assert.deepEqual(args,{p_request_id:id(2),p_address_id:id(3),p_lines:intent.lines,p_coupon:'SAVE'});return {data:quote};}};
 const result=await quoteOrder(db,account,intent,env,now);assert.equal(result.ok,true);assert.equal(result.quote.totalMinor,24000);assert.equal(result.quote.lines[0].unitPriceMinor,10000);assert.equal('customer_id' in result.quote,false);
});
test('quote rejects foreign, expired, excessive lifetime, invalid currency and mismatched inputs',async()=>{
 for(const changes of [{customer_id:id(9)},{request_id:id(9)},{address_id:id(9)},{coupon:'OTHER'},{currency:'USD'},{payment_method:'card'},{quote_id:'bad'},{expires_at:new Date(now).toISOString()},{expires_at:new Date(now+16*60000).toISOString()}])assert.equal((await quoteOrder(respond({...quote,...changes}),account,intent,env,now)).code,'unconfirmed');
});
test('quote rejects price tampering, wrong lines, overflow and unbalanced totals',async()=>{
 for(const changes of [{subtotal_minor:1},{shipping_minor:-1},{discount_minor:20001},{total_minor:0},{total_minor:24001},{lines:[{...quote.lines[0],quantity:3}]},{lines:[{...quote.lines[0],product_id:id(9)}]},{lines:[{...quote.lines[0],unit_price_minor:Number.MAX_SAFE_INTEGER}]},{lines:[{...quote.lines[0],unit_price_minor:0}]},{lines:[{...quote.lines[0],vendor_id:'bad'}]}])assert.equal((await quoteOrder(respond({...quote,...changes}),account,intent,env,now)).code,'unconfirmed');
 assert.equal((await quoteOrder(respond({...quote,coupon:null}),account,{...intent,coupon:''},env,now)).code,'unconfirmed');
});
test('confirmation refuses extra fields and unsafe amounts or invalid request IDs',async()=>{
 for(const c of [{...confirm,userId:id(9)},{...confirm,totalMinor:1.5},{...confirm,totalMinor:0},{...confirm,quoteId:'x'},{...confirm,quoteId:id(5)+'\n'},{...confirm,idempotencyKey:'bad'}]){assert.equal(checkoutConfirmation(c),false);assert.equal((await placeOrder(never,account,c,null,env)).code,'invalid');}
 assert.equal((await placeOrder(never,account,confirm,'raw referral',env)).code,'invalid');
});
test('COD placement only accepts exact unpaid placed receipt and passes hashed referral',async()=>{
 const hash='a'.repeat(64);const db={rpc:async(name,args)=>{assert.equal(name,'cp_customer_checkout_place_v1');assert.deepEqual(args,{p_quote_id:id(5),p_request_id:id(2),p_expected_total_minor:24000,p_referral_hash:hash});return {data:receipt};}};
 assert.deepEqual(await placeOrder(db,account,confirm,hash,env),{ok:true,orderId:id(7)});
});
test('placement rejects malformed, foreign, paid, unknown and mismatched outcomes',async()=>{
 for(const changes of [{customer_id:id(9)},{quote_id:id(9)},{request_id:id(9)},{total_minor:1},{currency:'USD'},{payment_method:'wallet'},{payment_status:'paid'},{status:'pending'},{order_id:'bad'}])assert.equal((await placeOrder(respond({...receipt,...changes}),account,confirm,null,env)).code,'unconfirmed');
 for(const db of [{rpc:async()=>({error:{message:'private'}})},{rpc:async()=>{throw Error('private');}}])assert.equal((await placeOrder(db,account,confirm,null,env)).code,'unconfirmed');
});
test('only explicit matching terminal tombstone permits abandoning an uncertain request',async()=>{
 const tombstone={...receipt,status:'not_placed',terminal:true,order_id:null,payment_status:null};
 assert.equal((await placeOrder(respond(tombstone),account,confirm,null,env)).code,'not_placed');
 for(const over of [{terminal:false},{order_id:id(7)},{customer_id:id(9)},{payment_status:'unpaid'}])assert.equal((await placeOrder(respond({...tombstone,...over}),account,confirm,null,env)).code,'unconfirmed');
});
test('existing server subtotal rejects unapproved and out of stock products',()=>{
 const {coupon,...base}=intent; const p={id:id(4),published:true,vendorApproved:true,vendorId:id(6),currency:'PKR',priceMinor:10000,availableStock:2};
 assert.equal(calculateOrderSubtotal(base,[p]).subtotalMinor,20000);
 for(const change of [{published:false},{vendorApproved:false},{availableStock:1},{currency:'USD'},{priceMinor:0}])assert.equal(calculateOrderSubtotal(base,[{...p,...change}]).ok,false);
});
test('address normalization refuses extra owner fields, missing text and malformed phones',()=>{
 assert.deepEqual(normalizeAddress({...addr,name:' Customer '}),{...addr,country_label:'Pakistan'});
 for(const a of [{...addr,user_id:id(9)},{...addr,city:''},{...addr,street:'x\ny'},{...addr,phone:'000'},{...addr,phone:'abcdefg'}])assert.equal(normalizeAddress(a),null);
});
test('address create and edit use narrow RPC and require exact owner and fields',async()=>{
 for(const target of [null,id(3)]){const db={rpc:async(name,args)=>{assert.equal(name,'cp_customer_address_save_v1');assert.deepEqual(args,{p_address_id:target,p_address:{...addr,country_label:'Pakistan'}});return {data:addressRow};}};assert.equal((await saveAddress(db,account,target,addr,env)).success,true);}
 for(const over of [{user_id:id(9)},{city:'Karachi'},{id:id(9)},{is_default:'true'}])assert.equal((await saveAddress(respond({...addressRow,...over}),account,id(3),addr,env)).success,false);
});
test('default address requires confirmed owner and actual default status',async()=>{
 assert.equal((await defaultAddress(respond(addressRow),account,id(3),env)).success,true);
 for(const over of [{user_id:id(9)},{is_default:false},{id:id(9)}])assert.equal((await defaultAddress(respond({...addressRow,...over}),account,id(3),env)).success,false);
});
test('wishlist add requires owned canonical receipt; all new customer writes fail closed',async()=>{
 const row={id:id(8),user_id:id(1),product_id:id(4)};
 assert.equal((await saveWishlist(respond(row),account,id(4),env)).success,true);
 assert.equal((await saveWishlist(respond({...row,user_id:id(9)}),account,id(4),env)).success,false);
 assert.equal((await saveWishlist(never,account,'bad',env)).success,false);
 assert.equal((await saveAddress(never,null,null,addr,env)).success,false);
 assert.equal((await defaultAddress(never,account,id(3),{})).success,false);
});
test('cancellation records only a request, never actual cancellation or refund',async()=>{
 const row={id:id(8),user_id:id(1),order_id:id(7),status:'requested'};
 assert.equal((await requestCancellation(respond(row),account,id(7),'Changed my mind',env)).success,true);
 for(const over of [{user_id:id(9)},{order_id:id(9)},{status:'cancelled'}])assert.equal((await requestCancellation(respond({...row,...over}),account,id(7),'Changed my mind',env)).success,false);
 assert.equal((await requestCancellation(never,account,id(7),'short',env)).success,false);
});
test('local cart scope, stock and duplicate quantity protections still hold',()=>{
 const p={id:id(4),name:'Test',price:100,currency:'PKR',inStock:true};
 assert.equal(cartScope(account,'customer',false),`customer:${account.id}`);assert.equal(cartScope(account,'vendor',false),null);
 const a=addDraft([],p,1);assert.equal(a.success,true);assert.equal(addDraft(a.items,p,1).items[0].quantity,2);assert.equal(addDraft(a.items,{...p,inStock:false},1).success,false);assert.equal(addDraft(a.items,p,99).success,false);
 assert.equal(restoreCart(JSON.stringify([...a.items,...a.items])).length,1);
});
