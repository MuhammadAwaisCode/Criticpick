import { isUuid } from './vendor-catalogue-input.js';

export function vendorReviewPath(requestId) {
  if (!isUuid(requestId)) throw new Error('Invalid application reference.');
  return '/superadmin/vendor-verification?requestId=' + encodeURIComponent(requestId);
}

export async function readVendorReviewQueue(db) {
  const summaries = [];
  const seen = new Set();
  let after = null;
  while (true) {
    const { data, error } = await db.rpc('cp_admin_kyc_queue', { p_after: after });
    if (error || !Array.isArray(data) || data.length > 50) throw new Error('Vendor application queue unavailable.');
    for (const row of data) {
      if (!isUuid(row?.id) || seen.has(row.id) || typeof row.onboarding_stage !== 'string') {
        throw new Error('Vendor application queue could not be confirmed.');
      }
      seen.add(row.id);
      if (row.onboarding_stage !== 'submitted') continue;
      summaries.push({
        id: row.id, name: row.store_name || row.legal_business_name || 'Unavailable',
        email: row.email || 'Unavailable', country: row.country || 'Unavailable',
        date: row.submitted_at?.slice(0, 10) || 'Unavailable', type: 'Vendor', status: 'Pending',
      });
    }
    if (data.length < 50) return summaries;
    after = data[data.length - 1].id;
  }
}
