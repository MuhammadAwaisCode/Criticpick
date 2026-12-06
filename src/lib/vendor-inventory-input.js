export const isQuantity = value => Number.isInteger(value) && value >= 0 && value <= 2147483647;
export function inventorySnapshot(data, productId) {
  if (data?.product_id !== productId || typeof data.inventory_exists !== 'boolean') throw new Error('Inventory response not verified.');
  if (!data.inventory_exists) {
    if (data.stock !== null || data.reserved_quantity !== null || data.low_stock_threshold !== null || data.available_quantity !== 0) throw new Error('Inventory response not verified.');
  } else if (![data.stock, data.reserved_quantity, data.low_stock_threshold].every(isQuantity) || data.reserved_quantity > data.stock || data.available_quantity !== data.stock - data.reserved_quantity) throw new Error('Inventory response not verified.');
  return { product_id: productId, inventory_exists: data.inventory_exists, stock: data.stock, reserved_quantity: data.reserved_quantity, low_stock_threshold: data.low_stock_threshold, available_quantity: data.available_quantity, updated_at: data.updated_at ?? null };
}
export function stockParams(productId, expected, stock, threshold) {
  const snapshot = inventorySnapshot(expected, productId);
  if (!isQuantity(stock) || !isQuantity(threshold) || stock < (snapshot.reserved_quantity ?? 0)) throw new Error('Enter valid whole quantities. Total stock cannot be below reserved stock.');
  return { p_product_id: productId, p_expected_stock: snapshot.stock, p_expected_reserved: snapshot.reserved_quantity, p_expected_threshold: snapshot.low_stock_threshold, p_new_stock: stock, p_low_stock_threshold: threshold };
}
export function parseQuantity(value) {
  if (typeof value !== 'string' || !/^\d{1,10}$/.test(value) || !isQuantity(Number(value))) return null;
  return Number(value);
}
