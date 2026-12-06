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
const teamUrl = await load('../src/services/affiliate/team.js', s => s
  .replace(/^import 'server-only';/, '').replace('../../lib/mlmLogic.js', mlmUrl).replace('./commission.js', commissionUrl));
const { replayAffiliateLedger: replay, planCommissionClear: clear, planAffiliatePayout: payout } = await import(await load('../src/services/affiliate/ledger.js', s => s
  .replace(/^import 'server-only';/, '').replace('./team.js', teamUrl)));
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
const p = {...policy, ledgerApproved:true, returnHoldDays:7, payoutApproved:true, payoutSchedule:'weekly_friday', timeZone:'Asia/Karachi', minimumPayoutMinor:100000,
  teamApproved:true, teamScope:'direct_silver_gold_diamond_gold_second_silver',breakaway:'hard_cutoff',silverCountBasis:'active_directs',rankQualificationTiming:'attribution'};
const affiliateId=rank.affiliateId, key=`affiliate:direct:${item.id}`;
const friday=Date.parse('2026-12-04T06:00:00Z');
const evt=(n,type,t,changes={})=>({id:uid(100+n),evidenceId:uid(200+n),type,at:t,affiliateId,currency:'PKR',verified:true,amountMinor:6000,
  key,orderId:item.orderId,orderItemId:item.id,policyVersion:p.version,...changes});
const pending=evt(1,'pending',at,{kind:'direct',holdDays:7});
const held=evt(2,'delivered',delivered,{deliveryVerified:true,deliveredAt:delivered,holdDays:7});
const cleared=evt(3,'cleared',now,{paymentReconciled:true,eligibilityVerified:true,returnStatus:'none',disputeStatus:'none',refundStatus:'none'});
const snap=(events,t=friday,changes={})=>({affiliateId,verified:true,complete:true,currency:'PKR',policyVersion:p.version,asOf:t,events,...changes});
const run=(events,t=friday,changes={},pol=p)=>replay(snap(events,t,changes),pol,t);
const hierarchy={verified:true,complete:true,policyVersion:p.version,orderId:item.orderId,asOf:at,chain:[{affiliateId,rank:'STARTER',parentId:null,verified:true,accountEligible:true,rankQualified:true,activeDirectCount:0}]};
const history=[pending,held,cleared];
const big=history.map(e=>({...e,amountMinor:120000}));
const beneficiaryId=uid(50), requestId=uid(51);
const reserved=evt(4,'payout_reserved',friday-3,{requestId,beneficiaryId,amountMinor:120000,reservationVerified:true});
const paid=evt(5,'payout_paid',friday-2,{requestId,beneficiaryId,amountMinor:120000,transferVerified:true});
const account={verified:true,asOf:friday,affiliateId,currency:'PKR',policyVersion:p.version,active:true,kycVerified:true,kycRevoked:false,
  beneficiaryVerified:true,beneficiaryRevoked:false,beneficiaryId,method:'bank',financialHoldsClear:true,fundingVerified:true,fundingAvailableMinor:120000};
const plan=(events=big,a=account,t=friday,pol=p,r=uid(52))=>payout(snap(events,t),pol,t,a,r);
test('pending and delivered commissions remain nonwithdrawable, cleared is a projection only',()=>{
  for(const [rows,expected] of [[[pending],[6000,0,0]],[[pending,held],[0,6000,0]],[history,[0,0,6000]]]){
    const r=run(rows);assert.equal(r.eligible,true);assert.deepEqual([r.pendingMinor,r.heldMinor,r.availableMinor],expected);
    assert.equal(r.postingAuthorized,false);assert.equal(r.payoutAuthorized,false);
  }
});
test('inclusive seven day deadline and verified payment, returns, disputes, refunds are enforced',()=>{
  for(const changes of [{at:now-1},{paymentReconciled:false},{returnStatus:'open'},{disputeStatus:'open'},{refundStatus:'partial'},{eligibilityVerified:false}])assert.equal(run([pending,held,{...cleared,...changes}]).eligible,false);
  assert.equal(run([{...pending,holdDays:14},held]).eligible,false);
  assert.equal(run([pending,{...held,deliveryVerified:false}]).eligible,false);
});
test('clear candidate recomputes original item and combined team budget, honors extended hold',()=>{
  const candidate=(r=rec,h=hierarchy,pol=p,events=[pending,held],t=now)=>clear(snap(events,t),pol,t,key,r,h);
  const ok=candidate();assert.equal(ok.eligible,true);assert.equal(ok.amountMinor,6000);assert.equal(ok.postingAuthorized,false);
  assert.equal(candidate(rec,hierarchy,{...p,returnHoldDays:14}).eligible,false);
  assert.equal(candidate({...rec,funding:{...funding,serviceFeeMinor:200000}}).reason,'commission_snapshot_mismatch');
  assert.equal(candidate({...rec,funding:{...funding,couponCostMinor:40000}}).eligible,false);
  assert.equal(candidate({...rec,item:{...item,returnStatus:'open'}}).eligible,false);
  assert.equal(candidate(rec,{...hierarchy,verified:false}).eligible,false);
});
test('reject missing, foreign, duplicated, out-of-order and incomplete journal evidence',()=>{
  for(const rows of [[null],[{...pending,type:undefined}],[pending,pending],[pending,{...pending,id:uid(400),evidenceId:uid(401)}],[pending,{...held,evidenceId:pending.evidenceId}],[pending,{...held,affiliateId:uid(9)}],[pending,{...held,at:at-1}],[pending,{...held,orderItemId:uid(99)}],[pending,{...pending,id:uid(400),evidenceId:uid(401),kind:'team',key:`affiliate:team:${item.id}:${affiliateId}`}],[cleared]]) assert.equal(run(rows).eligible,false);
  for(const change of [{complete:false},{verified:false},{currency:'USD'},{asOf:friday-1}])assert.equal(run(history,friday,change).eligible,false);
  assert.equal(run(history,friday,{}, {...p,ledgerApproved:false}).eligible,false);
});
test('verified cancellation removes pending or held amount; cleared history requires clawback',()=>{
  const cancel=evt(6,'cancelled',now,{cancellationVerified:true});
  for(const rows of [[pending,cancel],[pending,held,cancel]]){const r=run(rows);assert.equal(r.eligible,true);assert.equal(r.availableMinor+r.pendingMinor+r.heldMinor,0);}
  assert.equal(run([...history,cancel]).eligible,false);assert.equal(run([pending,{...cancel,cancellationVerified:false}]).eligible,false);
});
test('refund clawback is bounded and never silently rewrites the original earning',()=>{
  const refund=evt(6,'clawback',now+1,{amountMinor:2500,refundReconciled:true});
  const r=run([...history,refund]);assert.equal(r.availableMinor,3500);assert.equal(r.entries[0].amount,6000);assert.equal(r.entries[0].reversed,2500);
  assert.equal(run([...history,refund,{...refund,id:uid(500),evidenceId:uid(501),amountMinor:3501}]).eligible,false);
  assert.equal(run([...history,{...refund,refundReconciled:false}]).eligible,false);
});
test('reservation reduces available balance; only independently verified transfer becomes paid',()=>{
  let r=run([...big,reserved]);assert.equal(r.availableMinor,0);assert.equal(r.reservedMinor,120000);assert.equal(r.paidMinor,0);
  r=run([...big,reserved,paid]);assert.equal(r.reservedMinor,0);assert.equal(r.paidMinor,120000);
  assert.equal(run([...big,reserved,{...paid,transferVerified:false}]).eligible,false);
  assert.equal(run([...big,reserved,{...paid,beneficiaryId:uid(1000)}]).eligible,false);
  assert.equal(run([...big,reserved,paid,{...paid,id:uid(500),evidenceId:uid(501)}]).eligible,false);
});
test('unknown payout outcome remains reserved; release requires proof of no transfer',()=>{
  const release={...paid,type:'payout_released',noTransferVerified:true};
  assert.equal(run([...big,reserved,release]).availableMinor,120000);
  assert.equal(run([...big,reserved,{...release,noTransferVerified:false}]).eligible,false);
  assert.equal(run([...big,reserved,{...reserved,id:uid(500),evidenceId:uid(501),requestId:uid(55)}]).eligible,false);
  assert.equal(plan([...big,reserved]).reason,'payout_reconciliation_required');
  assert.equal(plan([...big,reserved,release],account,friday,p,requestId).eligible,false);
});
test('post-payout refund creates negative available balance and blocks further payout',()=>{
  const refund=evt(6,'clawback',friday-1,{amountMinor:10000,refundReconciled:true});
  const r=run([...big,reserved,paid,refund]);assert.equal(r.availableMinor,-10000);assert.equal(r.paidMinor,120000);
  assert.equal(plan([...big,reserved,paid,refund]).reason,'insufficient_available_funds');
});
test('Friday PK time and minimum payout apply only to verified, current funded KYC accounts',()=>{
  const r=plan();assert.equal(r.eligible,true);assert.equal(r.amountMinor,120000);assert.equal(r.payoutAuthorized,false);
  const boundary=Date.parse('2026-12-03T19:00:00Z');assert.equal(plan(big,{...account,asOf:boundary},boundary).eligible,true);
  assert.equal(plan(big,{...account,asOf:boundary-1},boundary-1).reason,'outside_payout_day');
  assert.equal(plan(history).reason,'insufficient_available_funds');
  for(const change of [{financialHoldsClear:false},{kycVerified:false},{kycRevoked:true},{beneficiaryRevoked:true},{affiliateId:uid(8)},{asOf:friday-1},{fundingVerified:false},{fundingAvailableMinor:119999},{policyVersion:'other'}])assert.equal(plan(big,{...account,...change}).eligible,false);
  assert.equal(plan(big,account,friday,{...p,payoutApproved:false}).eligible,false);
});
