const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = value => typeof value === 'string' && uuidPattern.test(value);
const clean = (value, max, required = true) => {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) throw new Error('Invalid or missing input.');
  return value.trim();
};
export function validSlug(value) {
  return typeof value === 'string' && value.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}
export function categoryInput(input) {
  const name = clean(input?.name, 100);
  if (!validSlug(input?.slug) || (input?.parentId != null && !isUuid(input.parentId))) throw new Error('Invalid category slug or parent.');
  return { p_name: name, p_slug: input.slug, p_parent_id: input.parentId ?? null };
}
export function draftInput(input) {
  if (!isUuid(input?.categoryId) || (input?.productId != null && !isUuid(input.productId)) || !validSlug(input?.slug)) throw new Error('Select a category and enter a valid slug.');
  if (typeof input.price !== 'string' || !/^\d{1,8}(?:\.\d{1,2})?$/.test(input.price.trim()) || Number(input.price) <= 0 || Number(input.price) > 99999999.99) throw new Error('Enter a positive PKR price, with at most two decimal places.');
  return { p_category_id: input.categoryId, p_title: clean(input.title, 255), p_description: clean(input.description ?? '', 20000, false), p_price: Number(input.price), p_sku: clean(input.sku, 100), p_slug: input.slug, p_product_id: input.productId ?? null };
}
