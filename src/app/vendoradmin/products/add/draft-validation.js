const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
const decimal = (value) => typeof value === 'string' && /^\d+(\.\d{1,2})?$/.test(value.trim()) && Number.isFinite(Number(value)) && Number(value) <= 99999999.99;
const quantity = (value) => typeof value === 'string' && /^\d+$/.test(value.trim()) && Number.isSafeInteger(Number(value)) && Number(value) <= 2147483647;
const optionalMeasure = (value) => value === '' || (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim()) && Number.isFinite(Number(value)) && Number(value) > 0);
export function validateProductImage(file) {
  return !!file && ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) && Number.isFinite(file.size) && file.size > 0 && file.size <= 3 * 1024 * 1024;
}
export function adjustImageIndex(index, removed, remaining) {
  return remaining <= 0 ? 0 : Math.max(0, Math.min(remaining - 1, index > removed ? index - 1 : index));
}
export function validateProductDraft(draft) {
  if (!text(draft.title, 200) || !text(draft.taxonomy, 100) || !text(draft.description, 10000)) return 'Enter a product title, category and description.';
  if (!decimal(draft.price) || Number(draft.price) <= 0) return 'Enter a positive price with up to two decimal places.';
  if (draft.comparePrice !== '' && (!decimal(draft.comparePrice) || Number(draft.comparePrice) < Number(draft.price))) return 'Compare price must be at least the base price.';
  if (!text(draft.sku, 100) || !quantity(draft.stock)) return 'Enter a SKU and a whole, nonnegative stock quantity.';
  if (![draft.weight, draft.dimLength, draft.dimWidth, draft.dimHeight].every(optionalMeasure)) return 'Shipping measurements must be positive numbers when supplied.';
  if (!Array.isArray(draft.images) || !draft.images.length || draft.images.length > 10 || draft.images.some(image => !validateProductImage(image.file))) return 'Select one to ten supported product images.';
  if (!Array.isArray(draft.variants) || draft.variants.length > 100) return 'Invalid variant list.';
  const skus = new Set();
  for (const v of draft.variants) {
    if (!text(v.sku, 100) || !quantity(v.stock) || (!text(v.dimension, 100) && !text(v.palette, 100))) return 'Each variant needs a SKU, stock and at least one option.';
    const key = v.sku.trim().toLowerCase();
    if (skus.has(key)) return 'Variant SKUs must be unique.';
    skus.add(key);
  }
  return null;
}
