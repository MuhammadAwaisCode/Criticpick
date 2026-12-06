import 'server-only';

const DAY = 86_400_000;
const blocked = (reason) => ({ eligible: false, reason });
const validTime = (value) => Number.isSafeInteger(value) && value > 0 && value <= 8_640_000_000_000_000 - 45 * DAY;

// Only trusted, independently verified server records may enter this predicate.
// A candidate result is not authorization to mutate any ledger or release money.
export function evaluateRewardEligibility(record, now, policy) {
  if (record?.kind === 'vendor') return vendorCandidate(record, now, policy);
  if (!record || !validTime(now)) return blocked('invalid_record');
  if (!['affiliate', 'cashback', 'vendor'].includes(record.kind)) return blocked('invalid_kind');
  if (record.environment !== 'live' || record.synthetic !== false) return blocked('non_live');
  if (record.currency !== 'PKR' || !Number.isSafeInteger(record.amountMinor) || record.amountMinor <= 0) return blocked('invalid_amount');
  if (record.ledgerStatus !== 'pending') return blocked('not_pending');
  if (record.accountEligible !== true || record.rewardVerified !== true) return blocked('unverified_eligibility');
  if (record.paymentReconciled !== true || record.deliveryVerified !== true) return blocked('unverified_order');
  if (record.returnStatus !== 'none' || record.disputeStatus !== 'none' || record.refundStatus !== 'none') return blocked('financial_hold');
  if (!validTime(record.deliveredAt) || record.deliveredAt > now) return blocked('invalid_delivery');
  // Provisional interpretation: seven full 24-hour periods after delivery.
  const eligibleAt = record.deliveredAt + 7 * DAY;
  if (now < eligibleAt) return { ...blocked('return_window'), eligibleAt };
  return { eligible: true, reason: 'candidate_only', eligibleAt };
}

// Application input contract for trusted server adapters; these are not RPC fields.
// Amounts are PKR minor units. Effects carry stable economic-event IDs across all categories.
const effectKinds = ['discount', 'tax', 'courier', 'refund', 'adjustment'];
const allocations = ['deduct', 'exclude'];
const minor = value => Number.isSafeInteger(value) && value >= 0;
const identity = value => typeof value === 'string' && value.length > 0 && value === value.trim();

function validAmountPolicy(p) {
  return p && ['gross', 'after_discount'].includes(p.commissionBasis)
    && Number.isInteger(p.commissionBps) && p.commissionBps >= 0 && p.commissionBps <= 10000
    && ['down', 'up', 'half_up'].includes(p.rounding)
    && [p.discount, p.courier, p.refund].every(v => allocations.includes(v))
    && ['add', 'deduct', 'exclude'].includes(p.tax);
}

export function calculateVendorAmount(input, policy) {
  if (!validAmountPolicy(policy)) return blocked('invalid_amount_policy');
  if (!input || input.currency !== 'PKR' || !identity(input.vendorId) || !identity(input.orderItemId)
    || !minor(input.grossMinor) || !Array.isArray(input.effects)) return blocked('invalid_amount');
  const totals = { discount: 0n, courier: 0n, tax: 0n, refund: 0n, adjustment: 0n };
  const seen = new Set();
  for (const e of input.effects) {
    if (!e || !identity(e.id) || !effectKinds.includes(e.kind) || e.verified !== true
      || e.currency !== input.currency || e.vendorId !== input.vendorId || e.orderItemId !== input.orderItemId
      || !Number.isSafeInteger(e.amountMinor) || (e.kind !== 'adjustment' && e.amountMinor < 0))
      return blocked('invalid_effect');
    if (seen.has(e.id)) return blocked('duplicate_effect');
    seen.add(e.id);
    totals[e.kind] += BigInt(e.amountMinor);
  }
  const gross = BigInt(input.grossMinor);
  if (totals.discount > gross || totals.refund > gross) return blocked('invalid_deduction');
  const basis = policy.commissionBasis === 'gross' ? gross : gross - totals.discount;
  const offset = { down: 0n, up: 9999n, half_up: 5000n }[policy.rounding];
  const commission = (basis * BigInt(policy.commissionBps) + offset) / 10000n;
  const applied = kind => policy[kind] === 'exclude' ? 0n : totals[kind];
  const tax = policy.tax === 'add' ? totals.tax : -applied('tax');
  const net = gross - commission - applied('discount') - applied('courier') - applied('refund') + tax + totals.adjustment;
  return { currency: 'PKR', grossMinor: String(gross), commissionMinor: String(commission),
    discountDeductionMinor: String(applied('discount')), courierDeductionMinor: String(applied('courier')),
    refundDeductionMinor: String(applied('refund')), taxAdjustmentMinor: String(tax),
    adjustmentMinor: String(totals.adjustment), netMinor: String(net > 0n ? net : 0n),
    shortfallMinor: String(net < 0n ? -net : 0n) };
}

// Trusted adapter inputs use PostgreSQL numeric text in major PKR units.
// Keep receipt arithmetic exact, including values outside the JS safe integer range.
function receiptMinor(text) {
  if (typeof text !== 'string' || text.length > 40 || !/^(0|[1-9]\d*)(\.\d{1,2}0*)?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
}

// Select total_price::text from the authoritative item. Keep unsupported large
// values blocked until the existing reward amount contract accepts BigInt.
export function mapSettlementItem(item) {
  const gross = receiptMinor(item?.total_price);
  if (gross === null || gross <= 0n || gross > BigInt(Number.MAX_SAFE_INTEGER)
    || item.currency !== 'PKR' || ![item.id, item.order_id, item.vendor_id].every(identity)) return null;
  return { orderItemId: item.id, orderId: item.order_id, vendorId: item.vendor_id,
    currency: item.currency, amountMinor: Number(gross) };
}

// Each row represents one canonical bank receipt's allocation to this item.
// otherAllocated covers every other item sharing that receipt in the same snapshot.
function allocatedReceiptMinor(r, policy) {
  const funding = r.funding;
  if (!identity(r.orderId) || !identity(policy.version) || policy.approved !== true
    || !identity(policy.allocationRuleVersion) || !funding || funding.orderId !== r.orderId
    || funding.orderItemId !== r.orderItemId || funding.vendorId !== r.vendorId || funding.currency !== 'PKR'
    || funding.policyVersion !== policy.version || funding.allocationRuleVersion !== policy.allocationRuleVersion
    || !Array.isArray(funding.receipts) || !funding.receipts.length) return null;
  const due = receiptMinor(funding.requiredReceipt);
  if (due === null || due <= 0n) return null;
  const kind = r.paymentMethod === 'cod' ? 'cod_remittance' : 'payment_capture';
  const seen = new Set();
  let total = 0n;
  for (const row of funding.receipts) {
    if (!row || !identity(row.receiptId) || seen.has(row.receiptId) || row.kind !== kind
      || row.orderId !== r.orderId || row.orderItemId !== r.orderItemId || row.vendorId !== r.vendorId
      || row.currency !== 'PKR' || row.authenticated !== true || row.reconciled !== true) return null;
    const receipt = receiptMinor(row.received);
    const allocated = receiptMinor(row.allocated);
    const other = receiptMinor(row.otherAllocated);
    if (receipt === null || allocated === null || other === null || allocated <= 0n
      || allocated + other > receipt) return null;
    total += allocated;
    seen.add(row.receiptId);
  }
  return total === due ? total : null;
}

function vendorCandidate(r, now, p) {
  const reasons = [];
  const dates = {};
  let amount = null;
  const result = () => ({ eligible: reasons.length === 0, reason: reasons[0] ?? 'candidate_only',
    holdReasons: reasons, dates, amount, payoutAuthorized: false });
  if (!p || !['onboarding', 'first_delivery'].includes(p.reserveStart)
    || !validTime(p.cycleAnchorAt) || !validAmountPolicy(p.amount)
    || p.keepReturnWindow !== true
    || ![p.satisfactionClearsEscrow, p.satisfactionClearsReserve].every(v => typeof v === 'boolean')) {
    reasons.push('invalid_settlement_policy');
    return result();
  }
  if (!validTime(now) || !validTime(r.deliveredAt) || r.deliveredAt > now) reasons.push('invalid_delivery');
  if (r.environment !== 'live' || r.synthetic !== false) reasons.push('non_live');
  if (r.ledgerStatus !== 'pending') reasons.push('not_pending');
  if (r.accountEligible !== true || r.rewardVerified !== true) reasons.push('unverified_eligibility');
  if (!identity(r.vendorId) || !identity(r.orderItemId) || r.beneficiary?.vendorId !== r.vendorId
    || !identity(r.beneficiary?.id) || r.beneficiary?.verified !== true || r.beneficiary?.active !== true)
    reasons.push('ineligible_beneficiary');
  const matchesItem = e => e && identity(e.id) && e.vendorId === r.vendorId && e.orderItemId === r.orderItemId && e.verified === true;
  if (r.deliveryVerified !== true || !matchesItem(r.delivery) || r.delivery.deliveredAt !== r.deliveredAt)
    reasons.push('unverified_delivery');
  const funded = allocatedReceiptMinor(r, p);
  if (r.paymentReconciled !== true || !['card','wallet','cod'].includes(r.paymentMethod)
    || funded === null) reasons.push('unverified_payment');
  if (r.returnStatus !== 'none' || r.disputeStatus !== 'none' || !['none','reconciled'].includes(r.refundStatus)
    || r.reversalStatus !== 'none') reasons.push('financial_hold');
  if (r.releaseEnabled !== true) reasons.push('release_disabled');
  if (r.vendorActivationEnabled !== true) reasons.push('vendor_activation_disabled');
  if (r.currency !== 'PKR' || !minor(r.amountMinor) || r.amountMinor === 0 || r.amountMinor !== r.financials?.grossMinor
    || r.financials?.vendorId !== r.vendorId || r.financials?.orderItemId !== r.orderItemId)
    reasons.push('invalid_financial_record');
  else {
    const calculated = calculateVendorAmount(r.financials, p.amount);
    if (calculated.reason) reasons.push(calculated.reason);
    else {
      amount = calculated;
      if (funded !== null && BigInt(amount.netMinor) > funded) reasons.push('insufficient_vendor_funding');
      if (amount.netMinor === '0') reasons.push('no_payable_amount');
      if (r.financials.effects.some(e => e.kind === 'refund' && e.amountMinor > 0) !== (r.refundStatus === 'reconciled'))
        reasons.push('refund_mismatch');
    }
  }
  const start = p.reserveStart === 'onboarding' ? r.onboardedAt : r.firstDeliveredAt;
  if (!validTime(start) || start > r.deliveredAt) reasons.push('invalid_reserve_start');
  const s = r.satisfaction;
  if (s != null && (!matchesItem(s) || !validTime(s.at) || s.at < r.deliveredAt || s.at > now))
    reasons.push('invalid_satisfaction');
  if (!reasons.includes('invalid_delivery') && !reasons.includes('invalid_reserve_start') && !reasons.includes('invalid_satisfaction')) {
    dates.reserveEnd = start + 45 * DAY;
    dates.escrowEnd = r.deliveredAt + 15 * DAY;
    dates.returnEnd = r.deliveredAt + 7 * DAY;
    const end = (normal, early) => s && early ? Math.min(normal, s.at) : normal;
    const reserve = end(dates.reserveEnd, p.satisfactionClearsReserve);
    const escrow = end(dates.escrowEnd, p.satisfactionClearsEscrow);
    // cp_order_open_case accepts returns through the deadline, inclusive.
    const returns = dates.returnEnd + 1;
    dates.clearAt = Math.max(reserve, escrow, returns);
    const cycle = 15 * DAY;
    const cutoff = time => p.cycleAnchorAt + Math.max(0, Math.ceil((time - p.cycleAnchorAt) / cycle)) * cycle;
    dates.firstEligibleCutoff = cutoff(dates.clearAt);
    dates.latestCutoff = now < p.cycleAnchorAt ? null : p.cycleAnchorAt + Math.floor((now - p.cycleAnchorAt) / cycle) * cycle;
    dates.nextScheduledCutoff = cutoff(Math.max(now, dates.clearAt));
    if (now < reserve) reasons.push('initial_reserve');
    if (now < escrow) reasons.push('order_escrow');
    if (now < returns) reasons.push('return_window');
    if (now < dates.firstEligibleCutoff) reasons.push('awaiting_cutoff');
  }
  return result();
}

