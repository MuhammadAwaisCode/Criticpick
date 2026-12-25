import { isActiveCustomer } from '../../lib/permissions-core.js';
import { validateOrderIntent, checkoutConfirmation } from '../orders/order-intent.js';
import { isPublicUuid } from '../../lib/public-catalogue-data.js';

const fail = code => ({ok:false,code});
const money = n => Number.isSafeInteger(n) && n >= 0;
const exact = (value, fields) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === fields.length && fields.every(k=>Object.hasOwn(value,k));
function stagingCheckoutEnabled(env) {
 const match = typeof env?.NEXT_PUBLIC_SUPABASE_URL === 'string' && /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(env.NEXT_PUBLIC_SUPABASE_URL);
 return env?.CUSTOMER_CHECKOUT_STAGING_ENABLED === 'true' && !!match && match[1] !== 'tyalwttsquvgccpxqkeo' && match[1] === env.CUSTOMER_CHECKOUT_STAGING_REF;
}
export function checkoutEnabled(env) {
 return stagingCheckoutEnabled(env) || (
   env?.CUSTOMER_COD_PRODUCTION_ENABLED === 'true' &&
   ['https://tyalwttsquvgccpxqkeo.supabase.co','https://tyalwttsquvgccpxqkeo.supabase.co/'].includes(env.NEXT_PUBLIC_SUPABASE_URL)
 );
}
export function walletCheckoutEnabled(env) {
 return stagingCheckoutEnabled(env) && env.CUSTOMER_WALLET_STAGING_ENABLED === 'true' && env.CUSTOMER_WALLET_REDEMPTION_STAGING_ENABLED === 'true';
}
const authorized = account => isActiveCustomer(account) && isPublicUuid(account.id);
export function checkoutIntent(input) {
 const wallet = exact(input,['idempotencyKey','addressId','paymentMethod','lines','coupon','useWallet']) && input.useWallet === true;
 if ((!exact(input,['idempotencyKey','addressId','paymentMethod','lines','coupon']) && !wallet) || input.paymentMethod !== 'cod' || typeof input.coupon !== 'string' || input.coupon.length > 64 || /[^A-Za-z0-9_-]/.test(input.coupon)) return null;
 const {coupon,useWallet,...raw} = input;
 const result = validateOrderIntent(raw);
 return result.ok ? {...result.intent,coupon:coupon || null,...(wallet?{useWallet:true}:{})} : null;
}
export async function quoteOrder(db,account,input,env,now=Date.now(),redemptionCeiling) {
 if (!checkoutEnabled(env)) return fail('unavailable');
 if (!authorized(account)) return fail('denied');
 const intent = checkoutIntent(input);
 if (!intent) return fail('invalid');
 const wallet=intent.useWallet===true;
 if(wallet&&(!walletCheckoutEnabled(env)||typeof redemptionCeiling!=='function'))return fail('unavailable');
 try {
  const {data:d,error} = await db.rpc(wallet?'cp_customer_checkout_wallet_quote_v1':'cp_customer_checkout_quote_v1',{p_request_id:intent.idempotencyKey,p_address_id:intent.addressId,p_lines:intent.lines,p_coupon:intent.coupon});
  if (error || d?.customer_id !== account.id || d.request_id !== intent.idempotencyKey || d.address_id !== intent.addressId || d.currency !== 'PKR' || d.payment_method !== 'cod' || d.coupon !== intent.coupon || !isPublicUuid(d.quote_id) || !Array.isArray(d.lines) || d.lines.length !== intent.lines.length) return fail('unconfirmed');
  const expiry = typeof d.expires_at === 'string' ? Date.parse(d.expires_at) : NaN;
  if (!Number.isFinite(expiry) || expiry <= now || expiry > now + 15*60*1000) return fail('unconfirmed');
  const expected = new Map(intent.lines.map(l=>[l.productId,l.quantity]));
  let subtotal = 0;
  for (const l of d.lines) {
   if (!expected.has(l?.product_id) || expected.get(l.product_id) !== l.quantity || !money(l.unit_price_minor) || l.unit_price_minor === 0 || !isPublicUuid(l.vendor_id)) return fail('unconfirmed');
   expected.delete(l.product_id); subtotal += l.unit_price_minor*l.quantity;
  }
  const addedTaxMinor = d.added_tax_minor === undefined && stagingCheckoutEnabled(env) ? 0 : d.added_tax_minor;
  if (!money(addedTaxMinor) || !money(subtotal+d.shipping_minor+addedTaxMinor)) return fail('unconfirmed');
  if (expected.size || !money(subtotal) || d.subtotal_minor !== subtotal || !money(d.shipping_minor) || !money(d.discount_minor) || d.discount_minor > subtotal || (!intent.coupon && d.discount_minor !== 0) || !money(d.total_minor) || d.total_minor <= 0 || !money(subtotal+d.shipping_minor) || d.total_minor !== subtotal+d.shipping_minor+addedTaxMinor-d.discount_minor) return fail('unconfirmed');
  let total=d.total_minor, walletFields={};
  if(wallet){
   const ceiling=redemptionCeiling({currency:'PKR',subtotal,activeBalance:d.wallet_available_minor,eligiblePayable:Math.min(subtotal-d.discount_minor,total-1)});
   if(!money(ceiling)||ceiling<=0||d.wallet_debit_minor!==ceiling||d.cod_due_minor!==total-ceiling||!money(d.cod_due_minor)||d.cod_due_minor<=0)return fail('unconfirmed');
   total=d.cod_due_minor;walletFields={walletDebitMinor:ceiling};
  }else if((d.wallet_debit_minor!=null&&d.wallet_debit_minor!==0)||(d.cod_due_minor!=null&&d.cod_due_minor!==total))return fail('unconfirmed');
  return {ok:true,quote:{quoteId:d.quote_id,idempotencyKey:d.request_id,subtotalMinor:subtotal,shippingMinor:d.shipping_minor,...(addedTaxMinor?{addedTaxMinor}:{}),discountMinor:d.discount_minor,totalMinor:total,...walletFields,expiresAt:d.expires_at,lines:d.lines.map(l=>({productId:l.product_id,quantity:l.quantity,unitPriceMinor:l.unit_price_minor}))}};
 } catch {return fail('unconfirmed');}
}
export async function placeOrder(db,account,input,referralHash,env) {
 if (!checkoutEnabled(env)) return fail('unavailable');
 if (!authorized(account)) return fail('denied');
 if (!checkoutConfirmation(input) || (referralHash !== null && (typeof referralHash !== 'string' || referralHash.length !== 64 || !/^[a-f0-9]{64}$/.test(referralHash)))) return fail('invalid');
 const wallet=Object.hasOwn(input,'walletDebitMinor');
 if(wallet&&!walletCheckoutEnabled(env))return fail('unavailable');
 try {
  const {data:d,error} = await db.rpc(wallet?'cp_customer_checkout_wallet_place_v1':'cp_customer_checkout_place_v1',{p_quote_id:input.quoteId,p_request_id:input.idempotencyKey,p_expected_total_minor:input.totalMinor+(wallet?input.walletDebitMinor:0),p_referral_hash:referralHash,...(wallet?{p_expected_wallet_debit_minor:input.walletDebitMinor,p_expected_cod_due_minor:input.totalMinor}:{})});
  if (error || d?.customer_id !== account.id || d.quote_id !== input.quoteId || d.request_id !== input.idempotencyKey || d.total_minor !== input.totalMinor+(wallet?input.walletDebitMinor:0) || d.currency !== 'PKR' || d.payment_method !== 'cod') return fail('unconfirmed');
  if(wallet&&d.cod_due_minor!==input.totalMinor)return fail('unconfirmed');
  if(!wallet&&((d.wallet_debit_minor!=null&&d.wallet_debit_minor!==0)||d.wallet_transaction_id!=null))return fail('unconfirmed');
  if (d.status === 'not_placed' && d.terminal === true && d.order_id === null && d.payment_status === null && (!wallet||(d.wallet_debit_minor===0&&d.wallet_transaction_id===null))) return fail('not_placed');
  if (d.payment_status !== 'unpaid' || d.status !== 'placed' || !isPublicUuid(d.order_id)) return fail('unconfirmed');
  if(wallet&&(d.wallet_debit_minor!==input.walletDebitMinor||!isPublicUuid(d.wallet_transaction_id)))return fail('unconfirmed');
  return {ok:true,orderId:d.order_id,...(wallet?{walletDebitMinor:d.wallet_debit_minor}:{})};
 } catch {return fail('unconfirmed');}
}
