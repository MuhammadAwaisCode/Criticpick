const uuid = value => typeof value === 'string' && value.length === 36 && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const uuid4 = value => uuid(value) && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const keys = (obj, names) => obj && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).length === names.length && names.every(k => Object.hasOwn(obj,k));
const reject = reason => ({ ok:false, reason });
export function validateOrderIntent(input) {
  if (!keys(input,['idempotencyKey','addressId','paymentMethod','lines']) || !uuid4(input.idempotencyKey) || !uuid(input.addressId) || !['cod','card','wallet'].includes(input.paymentMethod) || !Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 100) return reject('invalid_intent');
  const seen = new Set(), lines = [];
  for (const line of input.lines) {
    if (!keys(line,['productId','quantity']) || !uuid(line.productId) || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) return reject('invalid_line');
    const productId = line.productId.toLowerCase();
    if (seen.has(productId)) return reject('duplicate_line');
    seen.add(productId); lines.push({productId,quantity:line.quantity});
  }
  lines.sort((a,b)=>a.productId.localeCompare(b.productId));
  return {ok:true, intent:{idempotencyKey:input.idempotencyKey.toLowerCase(),addressId:input.addressId.toLowerCase(),paymentMethod:input.paymentMethod,lines}};
}
// Products must come from an independent server query, not the browser.
export function calculateOrderSubtotal(input, products) {
  const validated = validateOrderIntent(input);
  if (!validated.ok || !Array.isArray(products)) return reject('invalid_intent');
  const byId = new Map();
  for (const p of products) {
    if (!uuid(p?.id) || byId.has(p.id.toLowerCase())) return reject('invalid_products');
    byId.set(p.id.toLowerCase(),p);
  }
  let subtotalMinor = 0;
  const lines=[];
  for (const line of validated.intent.lines) {
    const p=byId.get(line.productId);
    if (!p || p.published !== true || p.vendorApproved !== true || !uuid(p.vendorId) || p.currency !== 'PKR' || !Number.isSafeInteger(p.priceMinor) || p.priceMinor <= 0 || !Number.isSafeInteger(p.availableStock) || p.availableStock < line.quantity) return reject('unavailable_product');
    const lineTotalMinor=p.priceMinor*line.quantity;
    subtotalMinor+=lineTotalMinor;
    if (!Number.isSafeInteger(subtotalMinor)) return reject('amount_overflow');
    lines.push({...line,vendorId:p.vendorId,unitPriceMinor:p.priceMinor,lineTotalMinor});
  }
  return {ok:true,currency:'PKR',subtotalMinor,lines};
}

export function checkoutConfirmation(input) {
  const wallet = keys(input,['quoteId','idempotencyKey','totalMinor','walletDebitMinor']);
  return Boolean((keys(input,['quoteId','idempotencyKey','totalMinor']) || (wallet && Number.isSafeInteger(input.walletDebitMinor) && input.walletDebitMinor > 0 && input.walletDebitMinor <= 50000 && Number.isSafeInteger(input.totalMinor + input.walletDebitMinor))) && uuid(input.quoteId) && input.quoteId === input.quoteId.toLowerCase() && uuid4(input.idempotencyKey) && input.idempotencyKey === input.idempotencyKey.toLowerCase() && Number.isSafeInteger(input.totalMinor) && input.totalMinor > 0);
}
