'use server';

import { createClient } from '@/lib/supabase/server';
import { getAccount, getVendorStatus } from '@/lib/permissions.js';
import { isUuid } from '@/lib/vendor-catalogue-input';
import { inventorySnapshot, stockParams } from '@/lib/vendor-inventory-input';

import { ownedPage, attachInventory } from '@/services/vendor/catalogue';
const fail = error => ({ success: false, error });
const unavailable = () => fail('Inventory operation not confirmed. Reload before retrying.');
async function vendorSession() {
  const db = await createClient();
  const account = await getAccount(db);
  if (!account || await getVendorStatus(db, account) !== 'active') return null;
  return { db, vendorId: account.id };
}
async function ownsProduct(session, productId) {
  const { data, error } = await session.db.from('products').select('id').eq('id', productId).eq('vendor_id', session.vendorId).eq('currency', 'PKR').maybeSingle();
  return !error && data?.id === productId;
}
export async function getVendorInventory(productId) {
  try {
    if (!isUuid(productId)) return fail('Invalid product ID.');
    const session = await vendorSession();
    if (!session) return fail('Approved vendor account required.');
    if (!await ownsProduct(session, productId)) return fail('Product unavailable.');
    const { data, error } = await session.db.rpc('get_product_inventory', { p_product_id: productId });
    if (error) return unavailable();
    return { success: true, inventory: inventorySnapshot(data, productId) };
  } catch { return unavailable(); }
}
export async function saveVendorInventory(productId, expected, stock, threshold) {
  if (!isUuid(productId)) return fail('Invalid product ID.');
  let params;
  try { params = stockParams(productId, expected, stock, threshold); } catch (e) { return fail(e.message); }
  try {
    const session = await vendorSession();
    if (!session) return fail('Approved vendor account required.');
    if (!await ownsProduct(session, productId)) return fail('Product unavailable.');
    const { data, error } = await session.db.rpc('set_product_stock', params);
    if (error) return error.code === '40001' ? fail('Stock changed. Reload inventory before saving again.') : unavailable();
    const inventory = inventorySnapshot({ ...data, inventory_exists: true }, productId);
    if (inventory.stock !== stock || inventory.low_stock_threshold !== threshold || inventory.reserved_quantity !== (expected.reserved_quantity ?? 0) || typeof data.changed !== 'boolean') return unavailable();
    return { success: true, inventory, changed: data.changed };
  } catch { return unavailable(); }
}
export async function listVendorInventory(cursor = null, search = '') {
  try {
    if ((cursor !== null && !isUuid(cursor)) || typeof search !== 'string' || search.length > 100 || search.includes('*')) return fail('Invalid inventory filter.');
    const session = await vendorSession();
    if (!session) return fail('Approved vendor account required.');
    const { db, vendorId } = session;
    let query = db.from('products').select('id,title,sku,is_approved,vendor_id,currency').eq('vendor_id', vendorId).eq('currency', 'PKR').order('id').limit(51);
    if (cursor) query = query.gt('id', cursor);
    // Literal search; avoid PostgREST expression interpolation and wildcard input.
    const term = search.trim();
    if (term) query = query.ilike('title', `%${term.replace(/[\\%_]/g, '\\$&')}%`);
    const { data, error } = await query;
    if (error || !Array.isArray(data)) return unavailable();
    const { products, next } = ownedPage(data, vendorId, cursor);
    if (!products.length) return { success: true, products: [], next: null };
    const result = await db.from('inventory').select('product_id,stock,reserved_quantity,low_stock_threshold,updated_at').in('product_id', products.map(p => p.id));
    if (result.error) return unavailable();
    return { success: true, products: attachInventory(products, result.data), next };
  } catch { return unavailable(); }
}
export async function listVendorStockHistory(productId) {
  try {
    if (!isUuid(productId)) return fail('Invalid product ID.');
    const session = await vendorSession();
    if (!session) return fail('Approved vendor account required.');
    const { db, vendorId } = session;
    const { data: owned, error: ownershipError } = await db.from('products').select('id').eq('id', productId).eq('vendor_id', vendorId).eq('currency', 'PKR').maybeSingle();
    if (ownershipError || owned?.id !== productId) return fail('Product unavailable.');
    const { data, error } = await db.from('inventory_adjustments').select('id,old_stock,new_stock,reserved_quantity,old_low_stock_threshold,new_low_stock_threshold,created_at').eq('vendor_id', vendorId).eq('product_id', productId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(50);
    return error || !Array.isArray(data) ? unavailable() : { success: true, entries: data };
  } catch { return unavailable(); }
}
