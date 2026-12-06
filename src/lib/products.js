import { fetchPublicStorefront } from '@/actions/storefrontActions';

// Keep the legacy export, but never allow a browser to approve its own listing.
export async function addProductToBucketsAndDB() {
  throw new Error('Product publishing is unavailable until vendor ownership and media permissions are verified.');
}

const currencies = new Set(['PKR', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'AUD', 'CAD', 'RUB']);
const sorts = new Set(['newest', 'price_asc', 'price_desc', 'price-asc', 'price-desc']);

function priceBound(value) {
  if (value === '') return null;
  if (typeof value !== 'number' && typeof value !== 'string') throw new Error('Invalid price filter.');
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(String(value).trim())) throw new Error('Invalid price filter.');
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) throw new Error('Invalid price filter.');
  return amount;
}

// Compatibility read: uses the same bounded, visibility-checked catalogue as Phase 4.
// Filtering covers the returned snapshot, not the entire marketplace.
export async function fetchFilteredProducts({
  search = '', category = 'All', minPrice = '', maxPrice = '', sortBy = 'newest', currency = '',
} = {}) {
  if (typeof search !== 'string' || search.length > 120 || typeof category !== 'string' || category.length > 100 ||
      !sorts.has(sortBy) || (currency !== '' && !currencies.has(currency))) throw new Error('Invalid catalogue filters.');
  const min = priceBound(minPrice);
  const max = priceBound(maxPrice);
  if (min !== null && max !== null && min > max) throw new Error('Invalid price range.');
  const response = await fetchPublicStorefront();
  if (!response?.success || !Array.isArray(response.products)) throw new Error('Catalogue temporarily unavailable.');
  const term = search.trim().toLowerCase();
  const cat = category.trim().toLowerCase();
  let rows = response.products.filter(row =>
    (!currency || row.currency === currency) &&
    (!cat || cat === 'all' || row.category.toLowerCase() === cat) &&
    (!term || [row.name, row.category].some(text => text.toLowerCase().includes(term))));
  const priceSort = sortBy !== 'newest';
  if ((priceSort || min !== null || max !== null) && new Set(rows.map(row => row.currency)).size > 1) {
    throw new Error('Select one currency before comparing prices.');
  }
  rows = rows.filter(row => (min === null || row.price >= min) && (max === null || row.price <= max));
  if (priceSort) rows.sort((a, b) => sortBy.endsWith('asc') ? a.price - b.price : b.price - a.price);
  // Preserve the older title/image_url aliases without exposing raw database rows.
  return rows.map(row => ({ ...row, title: row.name, image_url: row.image }));
}
