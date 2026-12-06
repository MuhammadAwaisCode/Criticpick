import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const load = async (path, transform) => {
  const text = await readFile(new URL(path, import.meta.url), 'utf8');
  return 'data:text/javascript;base64,' + Buffer.from(transform(text)).toString('base64');
};
const eligibility = await load('../src/services/settlement/eligibility.js', s => s.replace(/^import 'server-only';/, ''));
const mlmUrl = new URL('../src/lib/mlmLogic.js', import.meta.url).href;
const { evaluateDirectCommission: evaluate } = await import(await load('../src/services/affiliate/commission.js', s => s
  .replace(/^import 'server-only';/, '').replace('../../lib/mlmLogic.js', mlmUrl).replace('../settlement/eligibility.js', eligibility)));
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const day = 86400000, at = 1700000000000, delivered = at + day, now = delivered + 7*day + 1;
const policy = { approved: true, version: 'fixture-v1', basis: 'service_fee', rounding: 'down', rankTiming: 'attribution', vendorBudgetBps: 4000 };
const item = { id: uid(1), orderId: uid(2), customerId: uid(3), vendorId: uid(4), currency: 'PKR', paymentMethod: 'cod',
  environment: 'live', synthetic: false, ledgerStatus: 'pending', accountEligible: true, rewardVerified: true,
  paymentReconciled: true, deliveryVerified: true, returnStatus: 'none', disputeStatus: 'none', refundStatus: 'none', reversalStatus: 'none', deliveredAt: delivered };
const attribution = { verified: true, orderId: item.orderId, customerId: item.customerId, affiliateId: uid(5), linkId: uid(6),
  linkCreatedAt: at-day, linkExpiresAt: at+364*day, attributedAt: at, landingProductId: uid(9) };
const rank = { verified: true, name: 'STARTER', affiliateId: attribution.affiliateId, asOf: at, policyVersion: policy.version };
const funding = { verified: true, orderId: item.orderId, orderItemId: item.id, vendorId: item.vendorId, currency: 'PKR', policyVersion: policy.version,
  netMerchandiseMinor: 1000000, serviceFeeMinor: 100000, couponCostMinor: 0, cashbackCostMinor: 0, teamCostMinor: 0, otherPartnerCostMinor: 0 };
const rec = { item, attribution, rank, funding };
const run = (r = rec, p = policy, t = now) => evaluate(r, t, p);
const patch = (key, value) => ({ ...rec, [key]: { ...rec[key], ...value } });
test('direct COD and prepaid rates reuse documented rank policy; no financial authorization', () => {
  for (const [name, cod, prepaid] of [['STARTER',6000,8000],['SILVER',6000,8000],['GOLD',10000,12000],['DIAMOND',15000,17000]]) {
    for (const [paymentMethod, expected] of [['cod',cod],['card',prepaid],['wallet',prepaid],['bank_transfer',prepaid]]) {
      const result = run({ ...rec, item: {...item,paymentMethod}, rank: {...rank,name} });
      assert.equal(result.amountMinor,expected); assert.equal(result.eligible,true);
      assert.equal(result.postingAuthorized,false); assert.equal(result.payoutAuthorized,false);
    }
  }
});
test('unapproved basis, rounding, rank snapshot timing and budget policy fail closed', () => {
  for (const change of [{approved:false},{basis:'gross'},{rounding:'unknown'},{rankTiming:'current'},{vendorBudgetBps:10000},{version:''}]) assert.equal(run(rec,{...policy,...change}).eligible,false);
  assert.equal(run(rec,null).eligible,false);
});
test('store-wide attribution is order-bound and historical, not tied to landing product or expiry at payout', () => {
  assert.equal(run(patch('attribution',{landingProductId:uid(10)})).eligible,true);
  assert.equal(run(rec,policy,at+366*day).eligible,true);
  for (const change of [{orderId:uid(20)},{customerId:uid(20)},{affiliateId:item.customerId},{affiliateId:item.vendorId},{verified:false},{attributedAt:attribution.linkExpiresAt},{linkExpiresAt:attribution.linkExpiresAt+day}]) assert.equal(run(patch('attribution',change)).eligible,false);
});
test('unverified or unknown rank and mismatched snapshots never earn a candidate', () => {
  for (const change of [{name:'BRONZE'},{verified:false},{affiliateId:uid(20)},{asOf:at+1},{policyVersion:'other'}]) assert.equal(run(patch('rank',change)).eligible,false);
});
test('seven complete days including exact return deadline, real delivery and reconciled payment required', () => {
  assert.equal(run(rec,policy,delivered+7*day).eligible,false);
  assert.equal(run(rec,policy,delivered+7*day+1).eligible,true);
  for (const change of [{deliveryVerified:false},{paymentReconciled:false},{synthetic:true},{environment:'staging'},{returnStatus:'open'},{disputeStatus:'open'},{ledgerStatus:'approved'},{accountEligible:false},{rewardVerified:false},{deliveredAt:at-1},{paymentMethod:'unknown'}]) assert.equal(run(patch('item',change)).eligible,false);
});
test('refunds and reversals require reconciliation, never silently recompute paid amounts', () => {
  for (const change of [{refundStatus:'partial'},{refundStatus:'reconciled'},{reversalStatus:'pending'},{reversalStatus:undefined}]) assert.equal(run(patch('item',change)).reason,'refund_reconciliation_required');
});
test('combined coupon cashback and partner costs cannot exceed 40 percent of actual fee', () => {
  const costs = {couponCostMinor:10000,cashbackCostMinor:10000,teamCostMinor:10000,otherPartnerCostMinor:4000};
  assert.equal(run(patch('funding',costs)).eligible,true);
  assert.equal(run(patch('funding',{...costs,otherPartnerCostMinor:4001})).reason,'insufficient_promo_budget');
  assert.equal(run(rec,{...policy,basis:'net_merchandise'}).reason,'insufficient_promo_budget');
  assert.equal(run(patch('funding',{serviceFeeMinor:500000}),{...policy,basis:'net_merchandise'}).amountMinor,60000);
});
test('funding must match order item vendor currency and approved policy with exact safe minor units', () => {
  for (const change of [{verified:false},{orderId:uid(20)},{orderItemId:uid(20)},{vendorId:uid(20)},{currency:'USD'},{policyVersion:'other'},{serviceFeeMinor:1000001},{serviceFeeMinor:NaN},{serviceFeeMinor:0},{couponCostMinor:-1},{teamCostMinor:0.5},{cashbackCostMinor:undefined},{netMerchandiseMinor:Number.MAX_SAFE_INTEGER+1}]) assert.equal(run(patch('funding',change)).eligible,false);
});
test('rounding is integer exact and economic event key is stable across replays and rank changes', () => {
  const r = patch('funding',{serviceFeeMinor:10009});
  assert.equal(run(r).amountMinor,600);
  assert.equal(run(r,{...policy,rounding:'half_up'}).amountMinor,601);
  assert.equal(run().eventKey,`affiliate:direct:${item.id}`);
  assert.equal(run(patch('rank',{name:'GOLD'})).eventKey,run().eventKey);
});
