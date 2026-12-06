import { safeProductImage } from './storefront-navigation.js';

export const MAX_QUANTITY = 99;
const MAX_ITEMS = 100;
const currencies = new Set(['PKR','USD','EUR','GBP','AED','SAR','AUD','CAD','RUB']);
export const validQuantity = n => Number.isSafeInteger(n) && n >= 1 && n <= MAX_QUANTITY;
export function cartScope(user, role, loading) {
  if (loading) return null;
  if (!user && role === 'guest') return 'guest';
  return role === 'customer' && typeof user?.id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(user.id) ? `customer:${user.id}` : null;
}
function cleanItem(product, quantity) {
  if (!product || typeof product.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(product.id) ||
    typeof product.name !== 'string' || !product.name.trim() || typeof product.price !== 'number' ||
    !Number.isFinite(product.price) || product.price < 0 || product.price > Number.MAX_SAFE_INTEGER / (MAX_ITEMS * MAX_QUANTITY) || !currencies.has(product.currency) || !validQuantity(quantity)) return null;
  return { id: product.id, name: product.name.slice(0,300), price: product.price, currency: product.currency,
    image: safeProductImage(product.image, process.env.NEXT_PUBLIC_SUPABASE_URL), quantity };
}
export function restoreCart(raw) {
  try {
    const rows = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    const seen = new Set();
    return rows.slice(0,MAX_ITEMS).flatMap(row => {
      const item = cleanItem(row,row?.quantity);
      if (!item || seen.has(item.id)) return [];
      seen.add(item.id); return [item];
    });
  } catch { return []; }
}
export function addDraft(items, product, quantity) {
  if (product?.inStock !== true) return { success:false, error:'Availability is not confirmed.' };
  const item = cleanItem(product, quantity);
  if (!item) return { success:false, error:'Invalid product or quantity.' };
  const existing = items.find(row => row.id === item.id);
  if (existing && existing.currency !== item.currency) return { success:false, error:'Remove the existing item before changing currency.' };
  if (existing && !validQuantity(existing.quantity + quantity)) return { success:false, error:'Cart quantity limit reached.' };
  if (!existing && items.length >= MAX_ITEMS) return { success:false, error:'Cart item limit reached.' };
  return { success:true, items: existing ? items.map(row => row.id === item.id ? { ...item, quantity:row.quantity+quantity } : row) : [...items,item] };
}
export function draftTotals(items) {
  const totals = {};
  for (const item of items) totals[item.currency] = (totals[item.currency] || 0) + item.price * item.quantity;
  const values = Object.values(totals);
  return { totals, cartTotal: values.length === 0 ? 0 : values.length === 1 && Number.isFinite(values[0]) ? values[0] : null };
}
