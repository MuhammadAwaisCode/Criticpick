import { isAuthorizedSuperAdmin } from '../../lib/permissions-core.js';
import { validMarket, marketCurrencies } from '../vendor/market-settings.mjs';

export const filters = ['requested', 'approved', 'rejected', 'withdrawn', 'suspended', 'all'];
export const pageSize = 20;
export const transitions = Object.freeze({
  requested: ['approved', 'rejected'], approved: ['suspended'], suspended: ['approved'],
  withdrawn: [], rejected: [],
});
export const validId = value => typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value) && value.length === 36;
const timestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
const validReason = value => typeof value === 'string' && !!value.trim() && [...value].length <= 500 && !/[\u0000-\u001f\u007f-\u009f]/u.test(value);
const fail = error => ({ ok: false, error });
function queueRow(row, state) {
  return row && validId(row.vendorId) && validMarket(row.marketCode) && Object.hasOwn(transitions,row.state)
    && (state === 'all' || row.state === state) && timestamp(row.updatedAt) && row.commerceEnabled === false
    && row.currency === marketCurrencies[row.marketCode] && typeof row.marketName === 'string' && !!row.marketName.trim()
    && [row.storeName,row.storeSlug].every(value => value === null || typeof value === 'string');
}
function historyRow(row) {
  return row && validId(row.id) && validId(row.actorId) && timestamp(row.createdAt)
    && Object.hasOwn(transitions,row.previousState) && transitions[row.previousState].includes(row.decision)
    && validReason(row.reason);
}
export async function readMarketPage(db, account, {state, page, vendor, market}) {
  if (!isAuthorizedSuperAdmin(account)) return fail('Super Admin access with MFA is required.');
  const history = vendor !== undefined || market !== undefined;
  if (!Number.isInteger(page) || page < 1 || (page-1)*pageSize > 1000000 || !filters.includes(state)
      || (history && (!validId(vendor) || !validMarket(market)))) return fail('Invalid market page.');
  const paging = {p_offset:(page-1)*pageSize, p_limit:pageSize};
  try {
    const {data,error} = history
      ? await db.rpc('cp_admin_market_history_v1',{...paging,p_vendor:vendor,p_market:market})
      : await db.rpc('cp_admin_market_queue_v1',{...paging,p_state:state});
    if (error || !Array.isArray(data?.rows) || data.rows.length > pageSize || typeof data.hasMore !== 'boolean'
        || (data.hasMore && data.rows.length !== pageSize)
        || !data.rows.every(row => history ? historyRow(row) : queueRow(row,state))) throw Error();
    return {ok:true, rows:data.rows, hasMore:data.hasMore};
  } catch { return fail('Market records could not be loaded. Reload to try again.'); }
}
export async function reviewMarket(db, account, form) {
  if (!isAuthorizedSuperAdmin(account)) return fail('Super Admin access with MFA is required.');
  const vendor=form.get('vendor'), market=form.get('market'), state=form.get('state');
  const decision=form.get('decision'), reason=form.get('reason'), version=form.get('version');
  if (!validId(vendor) || vendor === account.id || !validMarket(market) || !Object.hasOwn(transitions,state)
      || !transitions[state].includes(decision) || !validReason(reason) || !timestamp(version)) return fail('Invalid market decision or reason.');
  try {
    const {data,error} = await db.rpc('cp_admin_market_review_v2',{
      p_vendor:vendor,p_market:market,p_expected_state:state,p_decision:decision,
      p_reason:reason.trim(),p_expected_updated_at:version,
    });
    if (error?.code === '40001') return fail('This request changed. Review the latest record before deciding.');
    if (error || data?.vendorId !== vendor || data.marketCode !== market || data.state !== decision || data.commerceEnabled !== false) throw Error();
    return {ok:true,message:'Market review recorded: ' + decision + '.'};
  } catch { return fail('Review could not be confirmed. Check the review history before retrying.'); }
}
