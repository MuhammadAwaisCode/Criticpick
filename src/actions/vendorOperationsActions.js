'use server';
import { createClient } from '@/lib/supabase/server';
import { getAccount, getVendorStatus } from '@/lib/permissions.js';
import { isUuid } from '@/lib/vendor-catalogue-input';
import { ownedPage, storeParams, storeSnapshot } from '@/services/vendor/catalogue';
import { diagnose } from '@/lib/vendor-operation-diagnostic';
const fail = error => ({ success: false, error });
async function session() {
  const db = await createClient();
  const account = await getAccount(db);
  return account && await getVendorStatus(db, account) === 'active' ? { db, id: account.id } : null;
}
export async function listVendorProducts(cursor = null, search = '') {
  try {
    if ((cursor !== null && !isUuid(cursor)) || typeof search !== 'string' || search.length > 100 || search.includes('*')) return fail('Invalid search.');
    const s = await session(); if (!s) return fail('An active vendor account is required.');
    let q = s.db.from('products').select('id,title,sku,category,price,is_approved,in_stock,vendor_id,currency').eq('vendor_id', s.id).eq('currency','PKR').order('id').limit(51);
    if (cursor) q = q.gt('id', cursor);
    if (search.trim()) q = q.ilike('title', `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`);
    const {data,error} = await q;
    if (error || !Array.isArray(data)) return fail('Could not load products. Please retry.');
    return {success:true, ...ownedPage(data,s.id,cursor)};
  } catch { return fail('Could not load products. Please retry.'); }
}
export async function getVendorProduct(id) {
  try {
    if (!isUuid(id)) return fail('Invalid product reference.');
    const s = await session(); if (!s) return fail('An active vendor account is required.');
    const {data,error} = await s.db.from('products').select('id,title,description,sku,slug,category_id,price,is_approved,vendor_id,currency').eq('id',id).eq('vendor_id',s.id).eq('currency','PKR').maybeSingle();
    if (error || data?.id !== id || data.vendor_id !== s.id || data.currency !== 'PKR' || typeof data.is_approved !== 'boolean') return fail('Product not found or access denied.');
    const {vendor_id, currency, ...product} = data;
    return {success:true,product};
  } catch { return fail('Could not load product.'); }
}
export async function getStoreSettings() {
  try {
    const s = await session(); if (!s) return fail('An active vendor account is required.');
    const {data,error} = await s.db.rpc('cp_vendor_store_settings');
    if (error) diagnose('store.read',error,'database');
    if (error) return fail(error.code === '42501' ? 'Store settings access denied.' : 'Store settings RPC unavailable.');
    if ((data && typeof data === 'object' && 'vendor_id' in data && data.vendor_id !== s.id) ||
        (Array.isArray(data) && data.some(row => row && 'vendor_id' in row && row.vendor_id !== s.id))) throw Error();
    if (data == null || (Array.isArray(data) && data.length === 0)) {
      diagnose('store.read',null,'missing_record');
      return fail('No saved store settings record was returned.');
    }
    return {success:true,settings:storeSnapshot(data)};
  } catch (error) { diagnose('store.read',error,'invalid_response'); return fail('Store settings response could not be verified.'); }
}
export async function saveStoreSettings(input) {
  try {
    let params;
    try { params=storeParams(input); } catch(e) { return fail(e.message); }
    const s=await session(); if(!s) return fail('An active vendor account is required.');
    const {data,error}=await s.db.rpc('cp_vendor_save_store_settings',params);
    if (error) diagnose('store.save',error,'database');
    if (error?.code==='40001') return fail('Settings changed. Reload before retrying.');
    if(error) return fail('Save not confirmed. Reload before retrying.');
    const row = Array.isArray(data) ? data[0] : data;
    if (row && 'vendor_id' in row && row.vendor_id !== s.id) throw Error();
    return {success:true,settings:storeSnapshot(data,params)};
  } catch {return fail('Save not confirmed. Reload before retrying.');}
}
