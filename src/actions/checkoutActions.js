'use server';
import { cookies } from 'next/headers';
import { createHash } from 'node:crypto';
import { createClient } from '@/lib/supabase/server';
import { getAccount } from '@/lib/permissions';
import { checkoutEnabled, walletCheckoutEnabled, quoteOrder, placeOrder } from '@/services/customer/checkout';

import { WALLET_POLICY, redemptionCeiling } from '@/services/wallet/policy';
import { readWalletStatement } from '@/services/wallet/statement';

export async function checkoutWalletAvailability() {
 if (!walletCheckoutEnabled(process.env)) return {ok:false};
 try {
  const db=(await createClient());
  const r=await readWalletStatement(db,await getAccount(db),null,process.env,WALLET_POLICY);
  return r.success?{ok:true,availableMinor:r.statement.totals.available}:{ok:false};
 }catch{return {ok:false};}
}
export async function quoteCheckout(input) {
 if (!checkoutEnabled(process.env)) return {ok:false,code:'unavailable'};
 try {const db=(await createClient());return await quoteOrder(db,await getAccount(db),input,process.env,Date.now(),redemptionCeiling);}catch{return {ok:false,code:'unconfirmed'};}
}
export async function placeCheckout(input) {
 if (!checkoutEnabled(process.env)) return {ok:false,code:'unavailable'};
 try {
  const db=(await createClient()),account=await getAccount(db);
  const token=(await cookies()).get('__Host-cp-referral')?.value;
  const hash=typeof token==='string' && token.length===64 && /^[a-f0-9]{64}$/.test(token) ? createHash('sha256').update(token,'ascii').digest('hex') : null;
  return await placeOrder(db,account,input,hash,process.env);
 } catch {return {ok:false,code:'unconfirmed'};}
}
