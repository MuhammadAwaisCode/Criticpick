'use server';

import { createClient } from '@/lib/supabase/server';
import { getAccount, isActiveCustomer } from '@/lib/permissions';
import { fetchPublicProduct } from '@/actions/storefrontActions';
import { isPublicUuid } from '@/lib/public-catalogue-data';
import { readWalletStatement } from '@/services/wallet/statement';
import { WALLET_POLICY } from '@/services/wallet/policy';
import { saveAddress, defaultAddress, saveWishlist, requestCancellation } from '@/services/customer/mutations';

const currencies = ['USD', 'PKR', 'EUR', 'GBP'];
const validId = (id) => (typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)) || (Number.isSafeInteger(id) && id > 0);

async function customerSession() {
  const supabase = await createClient();
  const user = await getAccount(supabase);
  if (!isActiveCustomer(user)) return null;
  return { supabase, user, profile: user.profile };
}

async function readRows(query) {
  try {
    const { data, error } = await query;
    return !error && Array.isArray(data) ? data : null;
  } catch { return null; }
}

function sectionQuery(supabase, userId, section) {
  switch (section) {
    case 'orders': return supabase.from('orders').select('id, order_number, total, currency, payment_method, destination_country:shipping_address->>country_code, status, tracking_number, courier_name, courier_url, current_step, placed_at, order_items(product_name, quantity)').eq('user_id', userId).order('placed_at', { ascending: false });
    case 'wishlist': return supabase.from('wishlist').select('id, product_id, products(id, name, price, in_stock)').eq('user_id', userId).order('created_at', { ascending: false });
    case 'addresses': return supabase.from('addresses').select('id, name, country_label, street, city, state, postal, phone, is_default').eq('user_id', userId).order('is_default', { ascending: false });
    case 'notifications': return supabase.from('notifications').select('id, title, message, is_read').eq('user_id', userId).order('created_at', { ascending: false }).limit(20);
    default: throw new Error('Invalid section');
  }
}

export async function fetchCustomerSection(section) {
  if (!['orders', 'wishlist', 'addresses'].includes(section)) return { success: false, error: 'Invalid section.' };
  try {
    const session = await customerSession();
    if (!session) return { success: false, error: 'Customer access could not be verified.' };
    const { supabase, user, profile } = session;
    const rows = await readRows(sectionQuery(supabase, user.id, section));
    if (rows === null) return { success: false, error: 'Unable to load this section.' };
    return { success: true, rows, ...(section === 'addresses' ? { currency: currencies.includes(profile.display_currency) ? profile.display_currency : null } : {}) };
  } catch { return { success: false, error: 'Unable to load this section.' }; }
}

export async function fetchCustomerPortalData() {
  try {
    const session = await customerSession();
    if (!session) return { success: false, error: 'Customer access could not be verified.' };
    const { supabase, user, profile } = session;
    const [orders, wishlist, addresses, notifications] = await Promise.all(
      ['orders', 'wishlist', 'addresses', 'notifications'].map(section => readRows(sectionQuery(supabase, user.id, section)))
    );
    return { success: true, orders, wishlist, addresses, notifications,
      initial: (profile.full_name || user.email || 'U').trim().charAt(0).toUpperCase() || 'U',
      currency: currencies.includes(profile.display_currency) ? profile.display_currency : null };
  } catch { return { success: false, error: 'Unable to load the customer portal.' }; }
}

async function removeOwned(table, id) {
  if (!validId(id)) return { success: false, error: 'Invalid record.' };
  try {
    const session = await customerSession();
    if (!session) return { success: false, error: 'Customer access could not be verified.' };
    const { data, error } = await session.supabase.from(table).delete()
      .eq('user_id', session.user.id).eq('id', id).select('id').single();
    if (error || data?.id == null || String(data.id) !== String(id)) throw new Error();
    return { success: true };
  } catch { return { success: false, error: 'Unable to remove the record.' }; }
}

export async function removeCustomerWishlistItem(id) { return removeOwned('wishlist', id); }
export async function removeCustomerAddress(id) { return removeOwned('addresses', id); }

export async function updateCustomerCurrency(currency) {
  if (!currencies.includes(currency)) return { success: false, error: 'Unsupported currency.' };
  try {
    const session = await customerSession();
    if (!session) return { success: false, error: 'Customer access could not be verified.' };
    const { data, error } = await session.supabase.from('profiles').update({ display_currency: currency })
      .eq('id', session.user.id).select('id, display_currency').single();
    if (error || data?.id !== session.user.id || data.display_currency !== currency) throw new Error();
    return { success: true };
  } catch { return { success: false, error: 'Unable to save currency preference.' }; }
}

export async function getCustomerWishlistProduct(productId) {
  if (!isPublicUuid(productId)) return { success: false, error: 'Invalid product.' };
  try {
    const session = await customerSession();
    if (!session) return { success: false, error: 'Customer access could not be verified.' };
    const { supabase, user } = session;
    const { data, error } = await supabase.from('wishlist').select('product_id, user_id')
      .eq('user_id', user.id).eq('product_id', productId).maybeSingle();
    if (error || data?.user_id !== user.id || data.product_id !== productId) return { success: false, error: 'Wishlist item not confirmed.' };
    const result = await fetchPublicProduct(productId);
    if (!result.success || result.product?.id !== productId || result.product.inStock !== true) return { success: false, error: 'Product is unavailable.' };
    return { success: true, product: result.product, customerId: user.id };
  } catch { return { success: false, error: 'Unable to confirm the wishlist product.' }; }
}

export async function saveCustomerAddress(id,input) {
  try {const s=await customerSession();return await saveAddress(s?.supabase,s?.user,id,input,process.env);}catch{return {success:false,error:'Unable to confirm address.'};}
}
export async function setCustomerDefaultAddress(id) {
  try {const s=await customerSession();return await defaultAddress(s?.supabase,s?.user,id,process.env);}catch{return {success:false,error:'Unable to confirm default address.'};}
}
export async function addCustomerWishlistItem(id) {
  try {const s=await customerSession();return await saveWishlist(s?.supabase,s?.user,id,process.env);}catch{return {success:false,error:'Unable to confirm wishlist item.'};}
}
export async function requestCustomerCancellation(id,reason) {
  try {const s=await customerSession();return await requestCancellation(s?.supabase,s?.user,id,reason,process.env);}catch{return {success:false,error:'Unable to confirm cancellation request.'};}
}

export async function fetchCustomerWallet(after = null) {
  try {
    const session = await customerSession();
    return await readWalletStatement(session?.supabase, session?.user, after, process.env, WALLET_POLICY);
  } catch { return { success:false, error:'Wallet records could not be verified.' }; }
}
