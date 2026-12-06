import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const load = async (path, transform) => {
  const text = await readFile(new URL(path, import.meta.url), 'utf8');
  return 'data:text/javascript;base64,' + Buffer.from(transform(text)).toString('base64');
};
const eligibility = await load('../src/services/settlement/eligibility.js', s => s.replace(/^import 'server-only';/, ''));
const mlmUrl = new URL('../src/lib/mlmLogic.js', import.meta.url).href;
const commissionUrl = await load('../src/services/affiliate/commission.js', s => s
  .replace(/^import 'server-only';/, '').replace('../../lib/mlmLogic.js', mlmUrl).replace('../settlement/eligibility.js', eligibility));
const { evaluateRankProgress, evaluateTeamCommission } = await import(await load('../src/services/affiliate/team.js', s => s
  .replace(/^import 'server-only';/, '').replace('../../lib/mlmLogic.js', mlmUrl).replace('./commission.js', commissionUrl)));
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
const qualification = { approved: true, version: policy.version, periodMode: 'calendar_month', timeZone: 'Asia/Karachi' };
const periodStart = Date.parse('2026-10-31T19:00:00Z'), periodEnd = Date.parse('2026-11-30T19:00:00Z');
const partner = (n, changes = {}) => ({ affiliateId: uid(n), parentId: rank.affiliateId, verified: true, periodStart, periodEnd,
  policyVersion: policy.version, eligiblePersonalSalesMinor: 600000, accountEligible: true, rankQualified: true, rank: 'STARTER', ...changes });
const progress = (directs, changes = {}, p = qualification) => evaluateRankProgress({ verified: true, complete: true, affiliateId: rank.affiliateId,
  periodStart, periodEnd, asOf: periodEnd, currency: 'PKR', policyVersion: policy.version, periodMode: qualification.periodMode, directs, ...changes }, p);
const roster = n => Array.from({length:n}, (_,i)=>partner(i+100));
test('Silver progress requires 25 active direct partners with PKR 6000 each, never a rank assignment', () => {
  assert.equal(progress(roster(24)).silverTeamThresholdMet,false);
  const q = progress(roster(25)); assert.equal(q.silverTeamThresholdMet,true); assert.equal(q.rankChangeAuthorized,false);
  const rows = roster(25); rows[0].eligiblePersonalSalesMinor = 599999;
  assert.equal(progress(rows).silverTeamThresholdMet,false);
  rows[0].eligiblePersonalSalesMinor = 600000; rows[0].accountEligible = false;
  assert.equal(progress(rows).activeDirects,24);
});
test('Gold and Diamond progress counts only independently qualified direct leaders', () => {
  const rows = Array.from({length:15},(_,i)=>partner(i+100,{rank:i<5?'SILVER':'GOLD'}));
  assert.equal(progress(rows).goldTeamThresholdMet,true); assert.equal(progress(rows).diamondTeamThresholdMet,true);
  rows[0].rankQualified=false; rows[14].rankQualified=false;
  assert.equal(progress(rows).goldTeamThresholdMet,false); assert.equal(progress(rows).diamondTeamThresholdMet,false);
});
test('duplicate, foreign, self and unverified qualification rows are rejected', () => {
  for (const rows of [[partner(100),partner(100)],[partner(100,{parentId:uid(8)})],[partner(5)],[partner(100,{verified:false})],[partner(100,{eligiblePersonalSalesMinor:NaN})],[partner(100,{rank:'BRONZE'})],[partner(100,{periodEnd:periodEnd+1})]]) assert.equal(progress(rows).eligible,false);
});
test('qualification requires approved complete period evidence and exact PK calendar or rolling month', () => {
  for (const change of [{complete:false},{verified:false},{currency:'USD'},{periodStart:periodStart+1},{asOf:periodEnd-1}]) assert.equal(progress([],change).eligible,false);
  assert.equal(progress([],{}, {...qualification,approved:false}).eligible,false);
  const rolling={...qualification,periodMode:'rolling_30_days'};
  assert.equal(progress([],{periodMode:'rolling_30_days'},rolling).eligible,true);
  assert.equal(progress([],{periodMode:'rolling_30_days',periodStart:periodStart+1},rolling).eligible,false);
});
const teamPolicy = {...policy,teamApproved:true,teamScope:'direct_silver_gold_diamond_gold_second_silver',breakaway:'hard_cutoff',silverCountBasis:'active_directs',rankQualificationTiming:'attribution'};
const leader = (n,name,parentId,changes={})=>({affiliateId:uid(n),rank:name,parentId,verified:true,accountEligible:true,rankQualified:true,activeDirectCount:25,...changes});
const hierarchy = chain=>({verified:true,complete:true,policyVersion:policy.version,orderId:item.orderId,asOf:at,chain});
const run = (chain, r=rec, p=teamPolicy, h={})=>evaluateTeamCommission(r,now,p,{...hierarchy(chain),...h});
const silver = [leader(5,'STARTER',uid(10)),leader(10,'SILVER',null)];
test('team scope requires explicit approval and Silver range 25 through 500', () => {
  for (const count of [24,25,500,501]) {
    const result=run([silver[0],{...silver[1],activeDirectCount:count}]);
    assert.equal(result.teamTotalMinor,count>=25&&count<=500?1000:0);
    assert.equal(result.postingAuthorized,false);
  }
  for(const p of [{teamApproved:false},{teamScope:'all'},{breakaway:'lifetime'},{rankQualificationTiming:'current'}]) assert.equal(run(silver,rec,{...teamPolicy,...p}).eligible,false);
});
test('Gold direct and Diamond proposed second-level Silver override share one economic budget', () => {
  const chain=[leader(5,'SILVER',uid(10)),leader(10,'GOLD',uid(11)),leader(11,'DIAMOND',null)];
  const r={...rec,rank:{...rank,name:'SILVER'}};
  const result=run(chain,r);
  assert.deepEqual(result.entries.map(e=>[e.level,e.rateBps,e.amountMinor]),[[2,100,1000],[3,50,500]]);
  assert.equal(result.teamTotalMinor,1500); assert.equal(result.direct.amountMinor,6000);
  assert.equal(run(chain,{...r,funding:{...funding,couponCostMinor:32501}}).reason,'insufficient_combined_promo_budget');
  assert.equal(run(chain,{...r,funding:{...funding,couponCostMinor:32500}}).eligible,true);
  assert.equal(run(chain,{...r,funding:{...funding,teamCostMinor:1}}).reason,'existing_team_cost_reconciliation_required');
});
test('Diamond direct Gold earns 1 percent; detached root never pays former sponsor', () => {
  const r={...rec,rank:{...rank,name:'GOLD'}};
  assert.equal(run([leader(5,'GOLD',uid(10)),leader(10,'DIAMOND',null)],r).teamTotalMinor,1000);
  const d={...rec,rank:{...rank,name:'DIAMOND'}};
  assert.equal(run([leader(5,'DIAMOND',null)],d).teamTotalMinor,0);
  assert.equal(run([leader(5,'DIAMOND',uid(10)),leader(10,'GOLD',null)],d).eligible,false);
});
test('reject circular, truncated, foreign and stale sponsor snapshots', () => {
  for (const chain of [[leader(5,'STARTER',uid(5)),leader(5,'GOLD',null)],[leader(5,'STARTER',uid(10))],[leader(8,'STARTER',null)],[silver[0],{...silver[1],verified:false}]]) assert.equal(run(chain).eligible,false);
  for (const h of [{complete:false},{orderId:uid(9)},{asOf:at+1},{policyVersion:'other'}]) assert.equal(run(silver,rec,teamPolicy,h).eligible,false);
});
test('retail eligibility, self-dealing and stable team event identifiers remain enforced', () => {
  assert.equal(run(silver,{...rec,item:{...item,deliveryVerified:false}}).eligible,false);
  assert.equal(run(silver,{...rec,item:{...item,refundStatus:'partial'}}).eligible,false);
  assert.equal(run([leader(5,'STARTER',item.customerId),leader(3,'GOLD',null)]).teamTotalMinor,0);
  assert.equal(run([silver[0],{...silver[1],rankQualified:false}]).teamTotalMinor,0);
  const a=run(silver).entries[0]; const b=run([silver[0],{...silver[1],rank:'GOLD'}]).entries[0];
  assert.equal(a.eventKey,b.eventKey); assert.equal(a.payoutAuthorized,false);
});
