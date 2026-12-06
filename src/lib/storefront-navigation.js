// Navigation only: every protected destination still requires server authorization.
export function accountDestination(role, signedIn) {
  if (!signedIn) return '/signin/customer';
  switch (role) {
    case 'vendor': return '/vendoradmin/profile';
    case 'affiliate': case 'affiliater': return '/affiliaterdashboard';
    case 'super_admin': case 'superadmin': return '/superadmin';
    case 'customer': return '/customerportal';
    default: return '/profile';
  }
}
export function signInDestination(role) {
  switch (role) {
    case 'vendor': return '/signin/vendor';
    case 'affiliate': case 'affiliater': return '/signin/affiliater';
    case 'super_admin': case 'superadmin': return '/signin?role=admin';
    default: return '/signin/customer';
  }
}
export function catalogueDestination(query, category) {
  const params = new URLSearchParams();
  if (typeof query === 'string' && query.trim()) params.set('q', query.trim().slice(0,120));
  if (typeof category === 'string' && category.trim() && category !== 'All') params.set('category', category.trim().slice(0,100));
  const suffix = params.toString();
  return suffix ? `/products?${suffix}` : '/products';
}
export function safeProductImage(value, origin) {
  if (typeof value !== 'string' || !value) return null;
  if (/^\/api\/catalogue\/product-image\?productId=[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}&imageId=[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)) return value;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === new URL(origin).origin && !url.username && !url.password && url.pathname.startsWith('/storage/v1/object/public/product-images/') ? url.href : null;
  } catch { return null; }
}
export function productPrice(value, currency) {
  if (!['PKR','USD','EUR','GBP','AED','SAR','AUD','CAD','RUB'].includes(currency) || !['number','string'].includes(typeof value) || !String(value).trim()) return 'Price unavailable';
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? `${currency} ${n.toLocaleString('en-US',{maximumFractionDigits:2})}` : 'Price unavailable';
}
