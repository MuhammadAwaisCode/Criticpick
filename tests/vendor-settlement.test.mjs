import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// The Next.js server-only marker has no Node test runtime. Load the same pure
// implementation in memory, stripping only the framework marker.
const source = await readFile(new URL('../src/services/settlement/eligibility.js', import.meta.url), 'utf8');
assert.match(source, /^import 'server-only';/);
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(source.replace(/^import 'server-only';/, '')).toString('base64');
const { evaluateRewardEligibility: evaluate, calculateVendorAmount: calculate, mapSettlementItem } = await import(moduleUrl);
const day = 86400000;
const at = n => 1700000000000 + n * day;
const evidence = { id: 'proof', vendorId: 'v', orderItemId: 'i', verified: true };
const policy = { approved: true, version: 'p1', allocationRuleVersion: 'a1',
  reserveStart: 'onboarding', cycleAnchorAt: at(0), satisfactionClearsEscrow: false,
  satisfactionClearsReserve: false, keepReturnWindow: true, amount: { commissionBasis: 'gross',
    commissionBps: 1000, rounding: 'half_up', discount: 'deduct', tax: 'add', courier: 'deduct', refund: 'deduct' } };
const receipt = { orderId: 'o', vendorId: 'v', orderItemId: 'i', currency: 'PKR', receiptId: 'bank-1',
  kind: 'cod_remittance', authenticated: true, reconciled: true, received: '12', allocated: '10', otherAllocated: '2' };
const funding = { orderId: 'o', vendorId: 'v', orderItemId: 'i', currency: 'PKR', policyVersion: 'p1',
  allocationRuleVersion: 'a1', requiredReceipt: '10', receipts: [receipt] };
const record = { kind: 'vendor', orderId: 'o', funding, vendorId: 'v', orderItemId: 'i', currency: 'PKR', amountMinor: 1000,
  environment: 'live', synthetic: false, accountEligible: true, rewardVerified: true, ledgerStatus: 'pending',
  paymentReconciled: true, deliveryVerified: true, deliveredAt: at(5), onboardedAt: at(0), firstDeliveredAt: at(5),
  beneficiary: { id: 'b', vendorId: 'v', verified: true, active: true },
  delivery: { ...evidence, deliveredAt: at(5) }, paymentMethod: 'cod',
  releaseEnabled: true, vendorActivationEnabled: true,
  returnStatus: 'none', disputeStatus: 'none', refundStatus: 'none', reversalStatus: 'none',
  financials: { grossMinor: 1000, currency: 'PKR', vendorId: 'v', orderItemId: 'i', effects: [] } };
const candidate = (r = {}, p = {}, now = at(60)) => evaluate({ ...record, ...r }, now, { ...policy, ...p });
const effect = (kind, amountMinor) => ({ ...evidence, currency: 'PKR', id: kind, kind, amountMinor });

test('reserve anchors, inclusive cutoffs and next cycle', () => {
  assert.equal(candidate({}, {}, at(45)-1).eligible, false);
  assert.equal(candidate({}, {}, at(45)).eligible, true);
  assert.equal(candidate({}, {}, at(45)+1).dates.nextScheduledCutoff, at(60));
  const delayed = candidate({}, { reserveStart: 'first_delivery' }, at(50));
  assert.deepEqual(delayed.holdReasons, ['awaiting_cutoff']);
  assert.equal(delayed.dates.firstEligibleCutoff, at(60));
});
test('order escrow survives an expired initial reserve', () => {
  const r = { deliveredAt: at(46), delivery: { ...evidence, deliveredAt: at(46) } };
  assert.ok(candidate(r).holdReasons.includes('order_escrow'));
  assert.equal(candidate(r, {}, at(61)).dates.firstEligibleCutoff, at(75));
  assert.equal(candidate(r, {}, at(75)).eligible, true);
});
test('verified satisfaction applies only configured exceptions; later cases hold', () => {
  const r = { satisfaction: { ...evidence, at: at(6) } };
  const p = { satisfactionClearsEscrow: true, satisfactionClearsReserve: true, cycleAnchorAt: at(6) };
  assert.ok(candidate(r, p, at(6)).holdReasons.includes('return_window'));
  assert.equal(candidate(r, { ...p, keepReturnWindow: false }, at(6)).reason, 'invalid_settlement_policy');
  assert.equal(candidate(r, p).dates.clearAt, at(12)+1);
  const boundary = { ...p, cycleAnchorAt: at(12) };
  assert.ok(candidate(r, boundary, at(12)).holdReasons.includes('return_window'));
  assert.equal(candidate(r, boundary, at(12)+1).reason, 'awaiting_cutoff');
  assert.equal(candidate(r, boundary, at(27)).eligible, true);
  assert.equal(candidate({ ...r, disputeStatus: 'open' }, p).eligible, false);
});
test('missing or invalid policy blocks eligibility', () => {
  assert.equal(evaluate(record, at(60)).reason, 'invalid_settlement_policy');
  for (const key of Object.keys(policy)) assert.equal(candidate({}, { [key]: null }).eligible, false);
  for (const key of Object.keys(policy.amount)) assert.equal(candidate({}, { amount: { ...policy.amount, [key]: null } }).eligible, false);
});
test('evidence, holds, release and ownership are independently required', () => {
  for (const r of [{ paymentReconciled: false }, { deliveryVerified: false }, { releaseEnabled: false },
    { returnStatus: 'open' }, { refundStatus: 'pending' }, { reversalStatus: 'pending' },
    { beneficiary: { ...record.beneficiary, vendorId: 'other' } }, { accountEligible: false },
    { delivery: { ...record.delivery, orderItemId: 'other' } }, { funding: { ...funding, vendorId: 'other' } },
    { paymentMethod: 'card' }, { satisfaction: { ...evidence, at: at(100) } },
    { financials: { ...record.financials, vendorId: 'other' } }]) assert.equal(candidate(r).eligible, false);
  assert.equal(candidate({ releaseEnabled: false }).reason, 'release_disabled');
  for (const vendorActivationEnabled of [false, undefined]) {
    assert.equal(candidate({ vendorActivationEnabled }).reason, 'vendor_activation_disabled');
  }
  assert.equal(candidate().payoutAuthorized, false);
});
test('exact commission, signed adjustments and reconciled deductions', () => {
  const effects = [effect('discount', 101), effect('refund', 50), effect('tax', 10), effect('courier', 20), effect('adjustment', -5)];
  const financials = { ...record.financials, effects };
  const p = { amount: { ...policy.amount, commissionBasis: 'after_discount' } };
  const c = candidate({ financials, refundStatus: 'reconciled' }, p);
  assert.equal(c.eligible, true);
  assert.equal(c.amount.commissionMinor, '90');
  assert.equal(c.amount.netMinor, '744');
  assert.ok(candidate({ financials }, p).holdReasons.includes('refund_mismatch'));
});
test('invalid money, repeated effects and negative payouts', () => {
  for (const grossMinor of [1.1, -1, NaN, '100', Number.MAX_SAFE_INTEGER+1])
    assert.equal(calculate({ ...record.financials, grossMinor }, policy.amount).reason, 'invalid_amount');
  assert.equal(calculate({ ...record.financials, currency: 'USD' }, policy.amount).reason, 'invalid_amount');
  const e = effect('refund', 10);
  assert.equal(calculate({ ...record.financials, effects: [e, e] }, policy.amount).reason, 'duplicate_effect');
  const c = candidate({ financials: { ...record.financials, effects: [effect('adjustment', -1000)] } });
  assert.equal(c.amount.netMinor, '0');
  assert.equal(c.amount.shortfallMinor, '100');
  assert.equal(c.eligible, false);
});
test('affiliate and cashback retain original seven-day result shape and financial holds', () => {
  for (const kind of ['affiliate', 'cashback']) {
    const r = { ...record, kind };
    assert.deepEqual(evaluate(r, at(12)-1), { eligible: false, reason: 'return_window', eligibleAt: at(12) });
    assert.deepEqual(evaluate(r, at(12)), { eligible: true, reason: 'candidate_only', eligibleAt: at(12) });
    assert.equal(evaluate({ ...r, refundStatus: 'open' }, at(12)).reason, 'financial_hold');
  }
});

test('partial remittances combine exactly under the same approved rule', () => {
  const receipts = [{ ...receipt, allocated: '3.0100' }, { ...receipt, receiptId: 'bank-2', allocated: '6.99' }];
  assert.equal(candidate({ funding: { ...funding, receipts } }).eligible, true);
  assert.equal(candidate({ funding: { ...funding, receipts: receipts.slice(1) } }).eligible, false);
  assert.equal(candidate({ funding: { ...funding, receipts: [receipt, receipt] } }).eligible, false);
});

test('receipt caps, provenance, identity and currency fail closed', () => {
  for (const change of [{ otherAllocated: '2.01' }, { allocated: '10.001' }, { received: 12 },
    { allocated: '1e1' }, { kind: 'cod_collection' }, { kind: 'carrier_observation' },
    { authenticated: false }, { reconciled: false }, { vendorId: 'other' },
    { orderId: 'other' }, { orderItemId: 'other' }, { currency: 'USD' }]) {
    assert.ok(candidate({ funding: { ...funding, receipts: [{ ...receipt, ...change }] } }).holdReasons.includes('unverified_payment'));
  }
  assert.equal(candidate({ funding: { ...funding, policyVersion: 'stale' } }).eligible, false);
});

test('net remittance may differ from gross; unsupported vendor funding remains blocked', () => {
  const withReceipt = value => ({ funding: { ...funding, requiredReceipt: value, receipts: [{ ...receipt, allocated: value }] } });
  assert.equal(candidate(withReceipt('9')).eligible, true);
  assert.ok(candidate(withReceipt('8.99')).holdReasons.includes('insufficient_vendor_funding'));
});

test('maps database item amounts without precision loss and accepts authenticated capture', () => {
  const item = { id: 'i', order_id: 'o', vendor_id: 'v', currency: 'PKR', total_price: '90071992547409.91' };
  assert.equal(mapSettlementItem(item).amountMinor, Number.MAX_SAFE_INTEGER);
  assert.equal(mapSettlementItem({ ...item, total_price: '90071992547409.92' }), null);
  assert.equal(mapSettlementItem({ ...item, total_price: 1.99 }), null);
  assert.equal(candidate({ paymentMethod: 'card', funding: { ...funding,
    receipts: [{ ...receipt, kind: 'payment_capture' }] } }).eligible, true);
});
