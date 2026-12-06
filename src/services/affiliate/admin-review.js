import { isAuthorizedSuperAdmin } from '../../lib/permissions-core.js';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const validId = id => typeof id === 'string' && id.length === 36 && uuid.test(id);
const filters = new Set(['all', 'pending', 'approved', 'rejected', 'suspended']);
const limit = 50;
const unavailable = () => ({ ok: false, rows: [], next: null });

// Recorded affiliate rows only. This is not an activation or verification authority.
export async function readAffiliateReview(db, account, { status = 'all', after = null } = {}) {
  if (!isAuthorizedSuperAdmin(account) || !filters.has(status) || (after !== null && !validId(after))) return unavailable();
  try {
    let query = db.from('affiliates').select('id,full_name,status,rank,created_at');
    if (status !== 'all') query = query.eq('status', status);
    if (after !== null) query = query.gt('id', after);
    const { data, error } = await query.order('id', { ascending: true }).limit(limit + 1);
    if (error || !Array.isArray(data) || data.length > limit + 1) return unavailable();
    let previous = after;
    const rows = [];
    for (const row of data) {
      if (!validId(row?.id) || (previous !== null && row.id <= previous) || typeof row.status !== 'string' || !row.status || (status !== 'all' && row.status !== status)) return unavailable();
      previous = row.id;
      rows.push({ id: row.id, name: typeof row.full_name === 'string' ? row.full_name : null, status: row.status,
        rank: typeof row.rank === 'string' ? row.rank : null, createdAt: typeof row.created_at === 'string' ? row.created_at : null });
    }
    return { ok: true, rows: rows.slice(0, limit), next: rows.length > limit ? rows[limit - 1].id : null };
  } catch { return unavailable(); }
}
