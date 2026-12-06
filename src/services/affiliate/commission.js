import 'server-only';
import mlm from '../../lib/mlmLogic.js';
import { evaluateRewardEligibility } from '../settlement/eligibility.js';

// Trusted server snapshots only; never expose this calculator as a public action.
// Monetary inputs are integer PKR minor units. No database or payment writes.
const money = v => Number.isSafeInteger(v) && v >= 0;
const time = v => Number.isSafeInteger(v) && v > 0 && v <= 8_640_000_000_000_000 - 365 * 86400000;
const id = v => typeof v === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const version = v => typeof v === 'string' && /^[a-zA-Z0-9_.-]{1,80}$/.test(v);
const day = 86400000;
const hold = reason => ({ eligible: false, reason, postingAuthorized: false, payoutAuthorized: false });

export function evaluateDirectCommission(record, now, policy) {
  if (!policy || policy.approved !== true || !version(policy.version)
      || !['service_fee', 'net_merchandise'].includes(policy.basis)
      || !['down', 'half_up'].includes(policy.rounding)
      || policy.rankTiming !== 'attribution' || policy.vendorBudgetBps !== 4000)
    return hold('unapproved_commission_policy');
  const { item, attribution: a, rank, funding: f } = record ?? {};
  if (!item || !a || !rank || !f || !time(now) || !id(item.id) || !id(item.orderId)
      || !id(item.vendorId) || !id(item.customerId) || item.currency !== 'PKR'
      || a.verified !== true || a.orderId !== item.orderId || a.customerId !== item.customerId
      || !id(a.affiliateId) || !id(a.linkId) || a.affiliateId === item.customerId
      || a.affiliateId === item.vendorId || !time(a.linkCreatedAt) || !time(a.linkExpiresAt)
      || !time(a.attributedAt) || a.linkExpiresAt !== a.linkCreatedAt + 365 * day
      || a.attributedAt < a.linkCreatedAt || a.attributedAt >= a.linkExpiresAt || a.attributedAt > now)
    return hold('invalid_attribution');
  // The original landing product is intentionally not a purchase restriction.
  const rates = mlm.directSaleRates(rank.name);
  if (!rates || rank.verified !== true || rank.affiliateId !== a.affiliateId
      || rank.asOf !== a.attributedAt || rank.policyVersion !== policy.version)
    return hold('unverified_rank');
  if (!['cod', 'card', 'wallet', 'bank_transfer'].includes(item.paymentMethod)) return hold('invalid_payment_method');
  if (item.refundStatus !== 'none' || item.reversalStatus !== 'none') return hold('refund_reconciliation_required');
  if (f.verified !== true || f.orderId !== item.orderId || f.orderItemId !== item.id
      || f.vendorId !== item.vendorId || f.currency !== 'PKR' || f.policyVersion !== policy.version
      || ![f.netMerchandiseMinor, f.serviceFeeMinor, f.couponCostMinor, f.cashbackCostMinor, f.teamCostMinor, f.otherPartnerCostMinor].every(money)
      || f.netMerchandiseMinor === 0 || f.serviceFeeMinor === 0 || f.serviceFeeMinor > f.netMerchandiseMinor)
    return hold('unverified_funding');
  const rateBps = rates[item.paymentMethod === 'cod' ? 'cod' : 'prepaid'] * 100;
  const base = BigInt(policy.basis === 'service_fee' ? f.serviceFeeMinor : f.netMerchandiseMinor);
  const amount = (base * BigInt(rateBps) + (policy.rounding === 'half_up' ? 5000n : 0n)) / 10000n;
  const budget = BigInt(f.serviceFeeMinor) * BigInt(policy.vendorBudgetBps) / 10000n;
  const otherCosts = [f.couponCostMinor, f.cashbackCostMinor, f.teamCostMinor, f.otherPartnerCostMinor].reduce((sum, cost) => sum + BigInt(cost), 0n);
  if (amount === 0n || amount + otherCosts > budget) return hold('insufficient_promo_budget');
  const eligibility = evaluateRewardEligibility({ ...item, kind: 'affiliate', amountMinor: Number(amount) }, now);
  if (!eligibility.eligible) return hold(eligibility.reason);
  // The return RPC accepts cases at the exact deadline, so wait beyond it.
  if (now <= eligibility.eligibleAt || item.deliveredAt < a.attributedAt) return hold('return_window');
  return {
    eligible: true, reason: 'candidate_only', currency: 'PKR', amountMinor: Number(amount), rateBps,
    affiliateId: a.affiliateId, orderId: item.orderId, orderItemId: item.id, linkId: a.linkId,
    policyVersion: policy.version, eventKey: `affiliate:direct:${item.id}`,
    postingAuthorized: false, payoutAuthorized: false,
  };
}
