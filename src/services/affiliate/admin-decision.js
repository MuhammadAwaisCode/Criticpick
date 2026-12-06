import { isAuthorizedSuperAdmin } from '../../lib/permissions-core.js';
import { applicationEnabled } from './application.js';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const validId = value => typeof value === 'string' && value.length === 36 && uuid.test(value);
const transitions = { pending: { approve: 'approved', reject: 'rejected' }, approved: { suspend: 'suspended' }, suspended: { reactivate: 'approved' } };
const denied = code => ({ ok: false, code });
export function allowedDecisions(status, activationReady) {
  if (typeof status !== 'string' || !Object.hasOwn(transitions, status)) return [];
  return Object.keys(transitions[status]).filter(action => !['approve', 'reactivate'].includes(action) || activationReady === true);
}

export async function readDecisionSnapshots(db, account, rows, env) {
  if (!applicationEnabled(env) || !isAuthorizedSuperAdmin(account) || !Array.isArray(rows) || rows.length > 50) return null;
  const ids = rows.map(row => row.id);
  if (ids.some(id => !validId(id)) || new Set(ids).size !== ids.length) return null;
  if (!ids.length) return new Map();
  try {
    const { data, error } = await db.rpc('cp_affiliate_admin_snapshots_v1', { p_ids: ids });
    if (error || !Array.isArray(data) || data.length !== rows.length) return null;
    const expected = new Map(rows.map(row => [row.id, row.status]));
    const result = new Map();
    for (const row of data) {
      if (!expected.has(row?.id) || result.has(row.id) || row.status !== expected.get(row.id) || !validId(row.revision) || typeof row.activation_ready !== 'boolean') return null;
      const last = row.last_decision;
      if (last !== null && (!last || last.id !== row.revision || !validId(last.actor_id) || typeof last.reason !== 'string' || typeof last.action !== 'string' || typeof last.at !== 'string')) return null;
      result.set(row.id, { revision: row.revision, actions: row.id === account.id ? [] : allowedDecisions(row.status, row.activation_ready), last });
    }
    return result;
  } catch { return null; }
}

export async function decideAffiliate(db, account, form, env) {
  if (!applicationEnabled(env)) return denied('unavailable');
  if (!isAuthorizedSuperAdmin(account)) return denied('denied');
  const id = form?.get('affiliateId'), revision = form?.get('revision'), request = form?.get('requestId');
  const status = form?.get('status'), action = form?.get('decision'), raw = form?.get('reason');
  if (!validId(id) || id === account.id || !validId(revision) || !validId(request) || !allowedDecisions(status, true).includes(action) || typeof raw !== 'string' || raw.length > 500 || raw.trim().length < 3 || /[\u0000-\u001f\u007f]/.test(raw)) return denied('invalid');
  try {
    const { data, error } = await db.rpc('cp_decide_affiliate_v1', { p_affiliate_id: id, p_expected_status: status, p_expected_revision: revision, p_request_id: request, p_action: action, p_reason: raw.trim() });
    const next = transitions[status][action];
    if (error || data?.affiliate_id !== id || data.actor_id !== account.id || data.request_id !== request || data.previous_status !== status || data.status !== next || data.action !== action || data.role_present !== (next === 'approved') || !validId(data.audit_id) || data.audit_id === revision) return denied('unconfirmed');
    return { ok: true, code: 'recorded', status: next };
  } catch { return denied('unconfirmed'); }
}
