import 'server-only';
import mlm from '../../lib/mlmLogic.js';
import { evaluateDirectCommission } from './commission.js';

const id = v => typeof v === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const integer = v => Number.isSafeInteger(v) && v >= 0;
const day = 86400000;
const validTime = v => integer(v) && v > 0 && v < 8_640_000_000_000_000 - 366 * day;
const calendarMonth = (start, end) => {
  // Proposed PK monthly boundaries, only when explicitly approved in policy.
  const offset = 5 * 3600000;
  const a = new Date(start + offset), b = new Date(end + offset);
  return a.getUTCDate() === 1 && b.getUTCDate() === 1
    && (start + offset) % day === 0 && (end + offset) % day === 0
    && b.getUTCFullYear() * 12 + b.getUTCMonth() === a.getUTCFullYear() * 12 + a.getUTCMonth() + 1;
};
const knownRank = v => mlm.directSaleRates(v) !== null;
const hold = reason => ({ eligible: false, reason, postingAuthorized: false, payoutAuthorized: false });

// Complete, trusted server aggregates only. Report qualification evidence, never assign a rank.
export function evaluateRankProgress(snapshot, policy) {
  const { affiliateId, periodStart, periodEnd, asOf, directs } = snapshot ?? {};
  if (policy?.approved !== true || !['calendar_month', 'rolling_30_days'].includes(policy.periodMode)
      || snapshot?.verified !== true || snapshot.complete !== true || snapshot.currency !== 'PKR'
      || snapshot.policyVersion !== policy.version || typeof policy.version !== 'string' || !policy.version
      || snapshot.periodMode !== policy.periodMode || !id(affiliateId)
      || ![periodStart, periodEnd, asOf].every(validTime) || periodStart >= periodEnd || asOf < periodEnd
      || (policy.periodMode === 'rolling_30_days' && periodEnd - periodStart !== 30 * day)
      || (policy.periodMode === 'calendar_month' && (policy.timeZone !== 'Asia/Karachi' || !calendarMonth(periodStart, periodEnd)))
      || !Array.isArray(directs)) return hold('unverified_qualification_period');
  const seen = new Set([affiliateId]);
  let active = 0, silver = 0, gold = 0;
  for (const p of directs) {
    if (!p || !id(p.affiliateId) || seen.has(p.affiliateId) || p.parentId !== affiliateId
        || p.verified !== true || p.periodStart !== periodStart || p.periodEnd !== periodEnd
        || p.policyVersion !== policy.version || !integer(p.eligiblePersonalSalesMinor)
        || typeof p.accountEligible !== 'boolean' || typeof p.rankQualified !== 'boolean'
        || !knownRank(p.rank)) return hold('invalid_direct_partner_evidence');
    seen.add(p.affiliateId);
    if (!p.accountEligible) continue;
    if (p.eligiblePersonalSalesMinor >= mlm.OTHER_RULES.activeDirectMinimumPV * 100) active++;
    if (p.rankQualified && p.rank === 'SILVER') silver++;
    if (p.rankQualified && p.rank === 'GOLD') gold++;
  }
  return { eligible: true, reason: 'progress_only', activeDirects: active, qualifiedDirectSilvers: silver,
    qualifiedDirectGolds: gold, silverTeamThresholdMet: active >= mlm.QUALIFICATION_HEADCOUNT.SILVER.directsRequired,
    goldTeamThresholdMet: silver >= mlm.QUALIFICATION_HEADCOUNT.GOLD.directsAtRequiredRank.count,
    diamondTeamThresholdMet: gold >= mlm.QUALIFICATION_HEADCOUNT.DIAMOND.directsAtRequiredRank.count,
    rankChangeAuthorized: false, postingAuthorized: false, payoutAuthorized: false };
}

// One economic item, complete effective sponsor chain at attribution time.
// The scope below is a proposed interpretation, NOT a default or automatic approval.
export function evaluateTeamCommission(record, now, policy, hierarchy) {
  if (policy?.teamApproved !== true || policy.teamScope !== 'direct_silver_gold_diamond_gold_second_silver'
      || policy.breakaway !== 'hard_cutoff' || policy.silverCountBasis !== 'active_directs'
      || policy.rankQualificationTiming !== 'attribution') return hold('unapproved_team_policy');
  const direct = evaluateDirectCommission(record, now, policy);
  if (!direct.eligible) return direct;
  const { item, attribution, rank, funding } = record;
  if (funding.teamCostMinor !== 0) return hold('existing_team_cost_reconciliation_required');
  const chain = hierarchy?.chain;
  if (hierarchy?.verified !== true || hierarchy.complete !== true || hierarchy.policyVersion !== policy.version
      || hierarchy.orderId !== item.orderId || hierarchy.asOf !== attribution.attributedAt
      || !Array.isArray(chain) || chain.length < 1 || chain.length > 256
      || chain[0]?.affiliateId !== attribution.affiliateId || chain[0]?.rank !== rank.name)
    return hold('unverified_sponsor_chain');
  const seen = new Set();
  for (let i = 0; i < chain.length; i++) {
    const p = chain[i];
    if (!p || !id(p.affiliateId) || seen.has(p.affiliateId) || p.verified !== true
        || !knownRank(p.rank) || typeof p.accountEligible !== 'boolean' || typeof p.rankQualified !== 'boolean'
        || !integer(p.activeDirectCount) || p.parentId !== (chain[i + 1]?.affiliateId ?? null)
        || (p.rank === 'DIAMOND' && p.parentId !== null)) return hold('invalid_sponsor_chain');
    seen.add(p.affiliateId);
  }
  if (!chain[0].accountEligible || !chain[0].rankQualified) return hold('unqualified_selling_partner');
  const base = BigInt(policy.basis === 'service_fee' ? funding.serviceFeeMinor : funding.netMerchandiseMinor);
  const entries = [];
  for (let i = 1; i <= Math.min(2, chain.length - 1); i++) {
    const p = chain[i];
    if (!p.accountEligible || !p.rankQualified || p.affiliateId === item.customerId || p.affiliateId === item.vendorId) continue;
    let rate = 0;
    const tier = mlm.RANK_TIERS[p.rank];
    if (i === 1 && p.rank === 'SILVER') {
      const [min, max] = tier.tier2OverrideAppliesToGroupSizeRange;
      if (p.activeDirectCount >= min && p.activeDirectCount <= max) rate = tier.tier2OverrideRate;
    } else if (i === 1 && p.rank === 'GOLD') rate = tier.tier2OverrideRate;
    else if (p.rank === 'DIAMOND' && i === 1 && rank.name === 'GOLD') rate = tier.tier2OverrideRate;
    else if (p.rank === 'DIAMOND' && i === 2 && chain[1].rank === 'GOLD' && chain[1].rankQualified && chain[1].accountEligible && chain[1].affiliateId !== item.customerId && chain[1].affiliateId !== item.vendorId && rank.name === 'SILVER') rate = tier.tier3OverrideRate;
    if (!rate) continue;
    const rateBps = Math.round(rate * 10000);
    const amount = (base * BigInt(rateBps) + (policy.rounding === 'half_up' ? 5000n : 0n)) / 10000n;
    if (amount === 0n) continue;
    entries.push({ affiliateId: p.affiliateId, orderId: item.orderId, orderItemId: item.id,
      currency: 'PKR', level: i + 1, rateBps, amountMinor: Number(amount), policyVersion: policy.version,
      eventKey: `affiliate:team:${item.id}:${p.affiliateId}`, postingAuthorized: false, payoutAuthorized: false });
  }
  const teamTotal = entries.reduce((sum, e) => sum + BigInt(e.amountMinor), 0n);
  const combined = BigInt(direct.amountMinor) + teamTotal + BigInt(funding.couponCostMinor) + BigInt(funding.cashbackCostMinor) + BigInt(funding.otherPartnerCostMinor);
  if (combined > BigInt(funding.serviceFeeMinor) * 4000n / 10000n) return hold('insufficient_combined_promo_budget');
  return { eligible: true, reason: 'candidate_only', direct, entries, teamTotalMinor: Number(teamTotal), postingAuthorized: false, payoutAuthorized: false };
}
