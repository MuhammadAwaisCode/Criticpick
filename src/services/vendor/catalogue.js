import { isUuid } from '../../lib/vendor-catalogue-input.js';
import { inventorySnapshot } from '../../lib/vendor-inventory-input.js';

// Only return rows belonging to the authenticated vendor, including the lookahead row.
export function ownedPage(rows, vendorId, cursor = null) {
  if (!isUuid(vendorId) || !Array.isArray(rows) || rows.length > 51) throw Error('Invalid catalogue response.');
  let previous = cursor?.toLowerCase() ?? '';
  for (const row of rows) {
    if (!isUuid(row?.id) || row.vendor_id !== vendorId || row.currency !== 'PKR' || row.id.toLowerCase() <= previous || typeof row.is_approved !== 'boolean' || typeof row.title !== 'string') throw Error('Invalid catalogue response.');
    previous = row.id.toLowerCase();
  }
  return { products: rows.slice(0, 50).map(({vendor_id, currency, ...row}) => row), next: rows.length === 51 ? rows[49].id : null };
}
export function attachInventory(products, rows) {
  if (!Array.isArray(rows) || rows.length > products.length) throw Error('Invalid inventory response.');
  const ids = new Set(products.map(p => p.id)), byId = new Map();
  for (const row of rows) {
    if (!ids.has(row?.product_id) || byId.has(row.product_id)) throw Error('Invalid inventory response.');
    byId.set(row.product_id, inventorySnapshot({...row, inventory_exists:true, available_quantity:row.stock-row.reserved_quantity}, row.product_id));
  }
  return products.map(p => ({...p, inventory:byId.get(p.id) ?? inventorySnapshot({product_id:p.id, inventory_exists:false, stock:null, reserved_quantity:null, low_stock_threshold:null, available_quantity:0}, p.id)}));
}
const fields = {display_name:150, tagline:150, description:4000, support_email:254, support_phone:40};
export function storeParams(input) {
  if (!Number.isInteger(input?.revision) || input.revision < 0 || input.revision >= 2147483647) throw Error('Reload store settings before saving.');
  const result = {p_revision:input.revision};
  for (const [key,max] of Object.entries(fields)) {
    const value = input[key];
    if (typeof value !== 'string' || value.length > max + 100 || value.trim().length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value) || (key !== 'description' && /[\r\n\t]/.test(value))) throw Error('Invalid '+key.replaceAll('_',' ')+'.');
    result['p_'+key] = value.trim();
  }
  if (result.p_display_name.length < 2 || (result.p_support_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.p_support_email)) || (result.p_support_phone && !/^\+[1-9][0-9]{7,14}$/.test(result.p_support_phone))) throw Error('Enter a valid display name and optional contact details (international phone format).');
  return result;
}
export function storeSnapshot(data, params = null) {
  if (Array.isArray(data)) {
    if (data.length !== 1) throw Error('A single saved store record is required.');
    [data] = data;
  }
  if (!data || typeof data !== 'object') throw Error('Store record unavailable.');
  const record = {...data};
  for (const key of ['tagline', 'description', 'support_email', 'support_phone']) {
    if (record[key] === null) record[key] = '';
  }
  const normalized = storeParams(record);
  const result = {revision:data.revision};
  for (const key of Object.keys(fields)) {
    result[key] = normalized['p_'+key];
    if (params && result[key] !== params['p_'+key]) throw Error('Store save not confirmed.');
  }
  if (params && result.revision !== params.p_revision+1) throw Error('Store save not confirmed.');
  return result;
}
