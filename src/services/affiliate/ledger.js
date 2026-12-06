import 'server-only';
import { evaluateTeamCommission } from './team.js';

// Trusted, complete server-side journal snapshots only. Never accept browser evidence.
// Replay and planning only: this module cannot post, reserve, transfer or authorize money.
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const money = v => Number.isSafeInteger(v) && v > 0;
const time = v => Number.isSafeInteger(v) && v > 0 && v < 8_640_000_000_000_000 - 14 * 86400000;
const version = v => typeof v === 'string' && /^[a-zA-Z0-9_.-]{1,80}$/.test(v);
const day = 86400000;
const denied = reason => ({ eligible: false, reason, postingAuthorized: false, payoutAuthorized: false });
const result = fields => ({ eligible: true, ...fields, postingAuthorized: false, payoutAuthorized: false });
const approved = p => p?.ledgerApproved === true && version(p.version)
  && Number.isInteger(p.returnHoldDays) && p.returnHoldDays >= 7 && p.returnHoldDays <= 14;

export function replayAffiliateLedger(snapshot, policy, now) {
  const { affiliateId, events, asOf } = snapshot ?? {};
  if (!approved(policy) || !time(now) || !uuid(affiliateId) || snapshot.verified !== true
      || snapshot.complete !== true || snapshot.currency !== 'PKR' || snapshot.policyVersion !== policy.version
      || asOf !== now || !Array.isArray(events)) return denied('unverified_ledger_snapshot');
  const entries = new Map(), itemKeys = new Set(), payouts = new Map(), seen = new Set(), evidence = new Set();
  let previous = 0, available = 0n, paid = 0n, reserved = 0n;
  for (const e of events) {
    if (!e || !uuid(e.id) || seen.has(e.id) || e.affiliateId !== affiliateId || e.currency !== 'PKR'
        || typeof e.type !== 'string' || e.verified !== true || !time(e.at) || e.at < previous || e.at > asOf
        || !money(e.amountMinor) || !uuid(e.evidenceId) || evidence.has(e.evidenceId)) return denied('invalid_journal_event');
    seen.add(e.id); evidence.add(e.evidenceId); previous = e.at;
    const amount = BigInt(e.amountMinor);
    if (e.type === 'pending') {
      const key = e.kind === 'direct' ? `affiliate:direct:${e.orderItemId}` : `affiliate:team:${e.orderItemId}:${affiliateId}`;
      if (!['direct','team'].includes(e.kind) || !uuid(e.orderId) || !uuid(e.orderItemId)
          || !version(e.policyVersion) || !Number.isInteger(e.holdDays) || e.holdDays < 7 || e.holdDays > 14 || e.key !== key || entries.has(key) || itemKeys.has(e.orderItemId)) return denied('invalid_commission_origin');
      itemKeys.add(e.orderItemId);
      entries.set(key, { key, orderId: e.orderId, orderItemId: e.orderItemId, policyVersion: e.policyVersion,
        amount, reversed: 0n, state: 'pending', createdAt: e.at, deliveredAt: null, holdDays: e.holdDays });
      continue;
    }
    if (e.type.startsWith('payout_')) {
      if (!uuid(e.requestId) || !uuid(e.beneficiaryId)) return denied('invalid_payout_identity');
      const p = payouts.get(e.requestId);
      if (e.type === 'payout_reserved') {
        if (p || reserved !== 0n || amount > available || e.reservationVerified !== true) return denied('invalid_payout_reservation');
        payouts.set(e.requestId, { amount, beneficiaryId: e.beneficiaryId, state: 'reserved' });
        available -= amount; reserved += amount;
      } else {
        if (!p || p.state !== 'reserved' || p.amount !== amount || p.beneficiaryId !== e.beneficiaryId) return denied('invalid_payout_transition');
        if (e.type === 'payout_paid' && e.transferVerified === true) {
          paid += amount; p.state = 'paid';
        } else if (e.type === 'payout_released' && e.noTransferVerified === true) {
          available += amount; p.state = 'released';
        } else return denied('unverified_transfer_outcome');
        reserved -= amount;
      }
      continue;
    }
    const c = entries.get(e.key);
    if (!c || c.orderId !== e.orderId || c.orderItemId !== e.orderItemId || c.policyVersion !== e.policyVersion) return denied('unknown_commission');
    if (e.type === 'delivered' && c.state === 'pending' && amount === c.amount
        && time(e.deliveredAt) && e.deliveredAt >= c.createdAt && e.deliveredAt <= e.at
        && e.holdDays === c.holdDays && e.deliveryVerified === true) {
      c.state = 'held'; c.deliveredAt = e.deliveredAt; c.holdDays = e.holdDays;
    } else if (e.type === 'cleared' && c.state === 'held' && amount === c.amount
        && e.at > c.deliveredAt + c.holdDays * day && e.paymentReconciled === true
        && e.returnStatus === 'none' && e.disputeStatus === 'none' && e.refundStatus === 'none'
        && e.eligibilityVerified === true) {
      c.state = 'cleared'; available += amount;
    } else if (e.type === 'cancelled' && ['pending','held'].includes(c.state) && amount === c.amount
        && e.cancellationVerified === true) {
      c.state = 'cancelled';
    } else if (e.type === 'clawback' && c.state === 'cleared' && e.refundReconciled === true
        && c.reversed + amount <= c.amount) {
      c.reversed += amount; available -= amount;
    } else return denied('invalid_commission_transition');
  }
  const safe = n => n >= -BigInt(Number.MAX_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER);
  const sum = state => [...entries.values()].filter(c => c.state === state).reduce((n,c) => n+c.amount,0n);
  const pending = sum('pending'), held = sum('held');
  if (![available, reserved, paid, pending, held].every(safe)) return denied('ledger_amount_overflow');
  return result({ reason: 'journal_projection_only', affiliateId, currency: 'PKR',
    pendingMinor: Number(pending), heldMinor: Number(held), availableMinor: Number(available),
    reservedMinor: Number(reserved), paidMinor: Number(paid),
    entries: [...entries.values()].map(c => ({ ...c, amount: Number(c.amount), reversed: Number(c.reversed) })),
    payoutRequestIds: [...payouts.keys()] });
}

// Clearing rechecks the same economic item and combined budget via the existing calculators.
export function planCommissionClear(snapshot, policy, now, key, record, hierarchy) {
  const ledger = replayAffiliateLedger(snapshot, policy, now);
  if (!ledger.eligible) return ledger;
  const c = ledger.entries.find(e => e.key === key);
  if (!c || c.state !== 'held' || c.policyVersion !== policy.version || c.deliveredAt !== record?.item?.deliveredAt
      || now <= c.deliveredAt + Math.max(c.holdDays, policy.returnHoldDays) * day) return denied('commission_not_clearable');
  const batch = evaluateTeamCommission(record, now, policy, hierarchy);
  if (!batch.eligible) return denied(batch.reason);
  const candidate = [batch.direct, ...batch.entries].find(e => e.eventKey === key);
  if (!candidate || candidate.affiliateId !== ledger.affiliateId || candidate.orderId !== c.orderId
      || candidate.orderItemId !== c.orderItemId || candidate.amountMinor !== c.amount) return denied('commission_snapshot_mismatch');
  return result({ reason: 'clear_candidate_only', eventKey: key, amountMinor: c.amount, affiliateId: ledger.affiliateId });
}

export function planAffiliatePayout(snapshot, policy, now, account, requestId) {
  const ledger = replayAffiliateLedger(snapshot, policy, now);
  if (!ledger.eligible) return ledger;
  if (policy.payoutApproved !== true || policy.payoutSchedule !== 'weekly_friday' || policy.timeZone !== 'Asia/Karachi'
      || !money(policy.minimumPayoutMinor) || policy.minimumPayoutMinor < 100000) return denied('unapproved_payout_policy');
  if (new Date(now + 5 * 3600000).getUTCDay() !== 5) return denied('outside_payout_day');
  if (!uuid(requestId) || ledger.payoutRequestIds.includes(requestId) || ledger.reservedMinor !== 0) return denied('payout_reconciliation_required');
  if (account?.verified !== true || account.asOf !== now || account.affiliateId !== ledger.affiliateId
      || account.currency !== 'PKR' || account.policyVersion !== policy.version || account.active !== true || account.kycVerified !== true
      || account.kycRevoked !== false || account.beneficiaryVerified !== true || account.beneficiaryRevoked !== false
      || !uuid(account.beneficiaryId) || !['bank','jazzcash','easypaisa','paypal','wise'].includes(account.method)
      || account.financialHoldsClear !== true || account.fundingVerified !== true || !money(account.fundingAvailableMinor)) return denied('unverified_payout_account');
  if (ledger.availableMinor < policy.minimumPayoutMinor || ledger.availableMinor > account.fundingAvailableMinor) return denied('insufficient_available_funds');
  return result({ reason: 'payout_candidate_only', requestId, affiliateId: ledger.affiliateId,
    currency: 'PKR', beneficiaryId: account.beneficiaryId, amountMinor: ledger.availableMinor });
}
