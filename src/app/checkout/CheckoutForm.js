'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { fetchCustomerSection } from '@/actions/customerActions';
import { quoteCheckout, placeCheckout, checkoutWalletAvailability } from '@/actions/checkoutActions';
import { checkoutConfirmation } from '@/services/orders/order-intent';
import { productPrice } from '@/lib/storefront-navigation';

const money = n => productPrice(n/100,'PKR');
const field = 'mt-1.5 w-full min-w-0 rounded-lg border border-stone-300 bg-white p-3 text-base focus:border-purple-700';
const button = 'w-full rounded-lg bg-purple-800 px-4 py-3 text-white font-semibold disabled:opacity-50';
function readRecovery(storageKey) {
 try {
  const raw=localStorage.getItem(storageKey);
  const record=raw===null?null:JSON.parse(raw);

  if(raw!==null&&!checkoutConfirmation(record)){
    throw Error();
  }

  return {
    ready:true,
    pending:record
      ? {confirmation:record,orderId:null}
      : null,
    notice:''
  };
 } catch {
  return {
    ready:false,
    pending:null,
    notice:'Checkout recovery storage is unavailable. No new order can be placed.'
  };
 }
}

export default function CheckoutForm({customerId,cartItems}) {
 const storageKey=`critipick_checkout_v1:${customerId}`;
 const [addresses,setAddresses]=useState(null),[address,setAddress]=useState(''),[coupon,setCoupon]=useState('');
 const [initial]=useState(()=>readRecovery(storageKey));
 const ready=initial.ready;

 const [quote,setQuote]=useState(null);
 const [pending,setPending]=useState(initial.pending);
 const [notice,setNotice]=useState(initial.notice);
 const [busy,setBusy]=useState(false);
 const [walletBalance,setWalletBalance]=useState(null),[useWallet,setUseWallet]=useState(false);
 const lock=useRef(false);
 const fingerprint=JSON.stringify(cartItems.map(i=>[i.id,i.quantity]).sort((a,b)=>a[0].localeCompare(b[0])));
 useEffect(()=>{
  let active=true;
  fetchCustomerSection('addresses').then(r=>{if(active&&r.success&&Array.isArray(r.rows))setAddresses(r.rows);}).catch(()=>{});
  checkoutWalletAvailability().then(r=>{if(active&&r.ok)setWalletBalance(r.availableMinor);}).catch(()=>{});
  return()=>{active=false;};
 },[storageKey]);
 async function run(task){if(lock.current)return;lock.current=true;setBusy(true);setNotice('');try{await task();}catch{setNotice('Operation not confirmed. Do not place a new order until its status is checked.');}finally{lock.current=false;setBusy(false);}}
 function changeAddress(v){setAddress(v);setQuote(null);}
 function changeCoupon(v){setCoupon(v);setQuote(null);}
 function requestQuote(){return run(async()=>{
  if(localStorage.getItem(storageKey)){setNotice('An earlier checkout needs recovery. Refresh this page.');return;}
  const r=await quoteCheckout({idempotencyKey:crypto.randomUUID(),addressId:address,paymentMethod:'cod',lines:cartItems.map(i=>({productId:i.id,quantity:i.quantity})),coupon:coupon.trim(),...(useWallet?{useWallet:true}:{})});
  if(!r.ok){setQuote(null);setNotice(r.code==='unavailable'?'Checkout is not enabled for this environment.':'Unable to verify price, stock, delivery or coupon. No order was placed.');return;}
  setQuote({...r.quote,fingerprint});
 });}
 function place(){return run(async()=>{
  let record=pending;
  if(!record){
   if(!quote||quote.fingerprint!==fingerprint||Date.parse(quote.expiresAt)<=Date.now()){setQuote(null);setNotice('Quote changed or expired. Request a new quote.');return;}
   if(localStorage.getItem(storageKey)){setNotice('An earlier checkout needs recovery. Refresh this page.');return;}
   record={confirmation:{quoteId:quote.quoteId,idempotencyKey:quote.idempotencyKey,totalMinor:quote.totalMinor,...(quote.walletDebitMinor?{walletDebitMinor:quote.walletDebitMinor}:{})},orderId:null};
   localStorage.setItem(storageKey,JSON.stringify(record.confirmation));setPending(record);
  }
  const r=await placeCheckout(record.confirmation);
  if(r.code==='not_placed'){if(localStorage.getItem(storageKey)===JSON.stringify(record.confirmation))localStorage.removeItem(storageKey);setPending(null);setQuote(null);setNotice('Server confirmed this request did not create an order. Request a fresh quote.');return;}
  if(!r.ok){setNotice('Order placement is not confirmed. Check order history or retry the same request; do not start a new order.');return;}
  const saved={...record,orderId:r.orderId};
  setPending(saved);setQuote(null);setUseWallet(false);setWalletBalance(null);
 });}
 function newCheckout(){return run(async()=>{
  if(localStorage.getItem(storageKey)!==JSON.stringify(pending.confirmation)){setNotice('Checkout recovery changed in another tab. Refresh before continuing.');return;}
  localStorage.removeItem(storageKey);setPending(null);setQuote(null);setNotice('Previous receipt dismissed. Review your cart before placing another order.');
  const wallet=await checkoutWalletAvailability();setWalletBalance(wallet.ok?wallet.availableMinor:null);
 });}
 if(pending) return <section className="space-y-3 rounded-lg border bg-white p-4 sm:p-6">
  {pending.orderId?<><h2 className="font-bold text-lg">Order placed — COD outstanding</h2>{Boolean(pending.confirmation.walletDebitMinor)&&<p className="text-sm">Wallet redeemed: {money(pending.confirmation.walletDebitMinor)} · COD due: {money(pending.confirmation.totalMinor)}</p>}<p className="text-sm break-all">Order ID: {pending.orderId}</p><p className="text-sm">The cart has been retained. Remove ordered items before starting another purchase.</p><Link className="underline text-purple-700" href="/customerportal/orders">View order history</Link><button type="button" className={button} disabled={busy} onClick={newCheckout}>Start another checkout</button></>:<><h2 className="font-bold">Previous order requires confirmation</h2><p className="text-sm">Retry only the same request for {money(pending.confirmation.totalMinor)} COD{pending.confirmation.walletDebitMinor?` plus ${money(pending.confirmation.walletDebitMinor)} wallet credit`: ''}. The backend must reconcile this request before you start another order.</p><button type="button" className={button} disabled={busy} onClick={place}>Recover order / retry same request</button><Link className="underline text-purple-700 text-sm" href="/customerportal/orders">Check order history</Link></>}
  {notice&&<p role="status" className="text-sm text-amber-800">{notice}</p>}
 </section>;
 const validCart=cartItems.length>0&&cartItems.every(i=>i.currency==='PKR');
 const validQuote=validCart&&quote?.fingerprint===fingerprint;
 return <section className="space-y-5 rounded-lg border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
  <h2 className="text-lg font-bold">Shipping address</h2>
  <label className="text-sm block">Saved delivery address<select className={field} value={address} disabled={busy||!ready} onChange={e=>changeAddress(e.target.value)}><option value="">Choose address</option>{addresses?.map(a=><option key={a.id} value={a.id}>{a.name} — {a.street}, {a.city}</option>)}</select></label>
  {addresses===null&&<p className="text-sm text-slate-500">Saved addresses not confirmed.</p>}
  <Link href="/customerportal/profile" className="text-sm text-purple-700 underline">Manage addresses</Link>
  <div className="border-t pt-4"><h2 className="font-bold">Payment method</h2><p className="text-sm">Cash on Delivery (subject to server eligibility). Online payment methods require verified gateway integration.</p></div>
  <label className="text-sm block">Coupon (optional)<input className={field} value={coupon} maxLength={64} disabled={busy||!ready} onChange={e=>changeCoupon(e.target.value)} autoComplete="off"/></label>
  {walletBalance>0&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={useWallet} disabled={busy||!ready} onChange={e=>{setUseWallet(e.target.checked);setQuote(null);}}/>Use wallet credit ({money(walletBalance)} available; final amount verified by server)</label>}
  {!validCart&&<p className="text-sm text-amber-800">Checkout requires a nonempty PKR cart.</p>}
  <button type="button" className={button} disabled={busy||!ready||!validCart||!address} onClick={requestQuote}>Verify order total</button>
  {validQuote&&<div className="space-y-2 border-t pt-4 text-sm"><p>Verified item subtotal: {money(quote.subtotalMinor)}</p><p>Delivery: {money(quote.shippingMinor)}</p>{Boolean(quote.addedTaxMinor)&&<p>Tax: {money(quote.addedTaxMinor)}</p>}<p>Discount: {money(quote.discountMinor)}</p>{Boolean(quote.walletDebitMinor)&&<p>Wallet credit: −{money(quote.walletDebitMinor)}</p>}<p className="font-bold text-lg">COD due: {money(quote.totalMinor)}</p><p className="text-xs">Quote valid until {new Date(quote.expiresAt).toLocaleTimeString()}. Stock and price are rechecked during placement.</p><button type="button" className={button} disabled={busy||!ready} onClick={place}>Confirm COD order</button></div>}
  {notice&&<p role="status" className="text-sm text-amber-800">{notice}</p>}
 </section>;
}
