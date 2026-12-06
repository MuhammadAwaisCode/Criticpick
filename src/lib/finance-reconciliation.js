const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const amounts=['order_total','line_total','cod_collection','cod_remittance','payment_capture','refund_evidence','journal_movement'];
const counts=['item_count','consumed_items','open_cases','evidence_count','entry_count'];
export const flagLabels={item_subtotal_mismatch:'Item subtotal mismatch',no_payment_evidence:'No payment evidence',cod_remittance_review:'COD remittance requires reconciliation',unexpected_capture_for_cod:'Unexpected capture on COD order',paid_without_receipt:'Paid status without recorded receipt',refund_reconciliation_required:'Refund reconciliation required',fulfillment_incomplete:'Fulfillment incomplete',unresolved_case:'Unresolved case',no_journal_entries:'No journal entries'};
const validAmount=v=>typeof v==='string'&&/^(0|[1-9]\d{0,23})\.\d{2}$/.test(v);
export const validFinanceCursor = v => v===null || (typeof v==='string' && uuid.test(v));
const minor=v=>BigInt(v.replace('.',''));
const text=v=>typeof v==='string'&&v.length>0&&v.length<=200&&!/[\x00-\x1f\x7f]/.test(v);
export function reconciliationPage(data,after=null){
 if(after!==null&&(typeof after!=='string'||!uuid.test(after)))throw new Error('Invalid cursor');
 if(!data||data.currency!=='PKR'||typeof data.as_of!=='string'||!Number.isFinite(Date.parse(data.as_of))||typeof data.finance_release!=='boolean'||typeof data.vendor_release!=='boolean'||!Array.isArray(data.orders)||data.orders.length>51)throw new Error('Invalid reconciliation response');
 let previous=after;
 const rows=[];
 for(const r of data.orders){
  if(!r||typeof r.id!=='string'||!uuid.test(r.id)||(previous!==null&&r.id<=previous)||!text(r.order_number)||!text(r.status)||!text(r.payment_status)||(r.payment_method!==null&&!text(r.payment_method))||!amounts.every(k=>validAmount(r[k]))||!counts.every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)||r.consumed_items>r.item_count||!Array.isArray(r.review_flags)||!r.review_flags.every(f=>typeof f==='string'&&Object.hasOwn(flagLabels,f)))throw new Error('Invalid reconciliation record');
  const flags=new Set(r.review_flags);
  if(flags.size!==r.review_flags.length)throw new Error('Duplicate review flag');
  const [total,line,collection,remittance,capture,refund,movement]=amounts.map(k=>minor(r[k]));
  const evidenceAmounts=[collection,remittance,capture,refund];
  if(evidenceAmounts.filter(n=>n>0n).length>r.evidence_count||(r.evidence_count>0&&!evidenceAmounts.some(n=>n>0n))||(r.entry_count===0)!==(movement===0n)||(r.item_count===0&&line!==0n))throw new Error('Inconsistent accounting counts');
  const expected={no_payment_evidence:r.evidence_count===0,cod_remittance_review:r.payment_method==='cod'&&remittance!==total,unexpected_capture_for_cod:r.payment_method==='cod'&&capture>0n,paid_without_receipt:r.payment_status==='paid'&&remittance===0n&&capture===0n,refund_reconciliation_required:refund>0n,unresolved_case:r.open_cases>0,no_journal_entries:r.evidence_count>0&&r.entry_count===0};
  if(Object.entries(expected).some(([k,v])=>flags.has(k)!==v)||(r.item_count===0&&!flags.has('item_subtotal_mismatch'))||((r.item_count===0||r.consumed_items!==r.item_count)&&!flags.has('fulfillment_incomplete')))throw new Error('Inconsistent reconciliation flags');
  const gross=r.payment_method==='cod'?collection:capture;
  const review=[];
  if(refund>0n){
   review.push('refund_allocation_required');
   if(refund>gross)review.push('refund_exceeds_recorded_gross');
  }
  if(r.open_cases>0)review.push('case_hold_review');
  if(flags.has('fulfillment_incomplete'))review.push('delivery_hold_review');
  if(flags.has('no_payment_evidence')||flags.has('paid_without_receipt')||flags.has('cod_remittance_review')||flags.has('unexpected_capture_for_cod'))review.push('funding_review');
  if(flags.has('item_subtotal_mismatch')||flags.has('no_journal_entries'))review.push('journal_review');
  rows.push({id:r.id,order_number:r.order_number,status:r.status,payment_status:r.payment_status,payment_method:r.payment_method,...Object.fromEntries([...amounts,...counts].map(k=>[k,r[k]])),review_flags:[...flags],review});
  previous=r.id;
 }
 return {currency:data.currency,as_of:data.as_of,finance_release:data.finance_release,vendor_release:data.vendor_release,orders:rows.slice(0,50),next:rows.length===51?rows[49].id:null};
}
export function formatAmount(v){if(!validAmount(v))throw new Error('Invalid amount');return 'PKR '+v.replace(/\B(?=(\d{3})+\.)/g,',');}

export const reviewLabels={refund_allocation_required:'Refund evidence requires item-level allocation and wallet, commission and vendor ledger reconciliation.',refund_exceeds_recorded_gross:'Recorded refunds exceed the recorded gross collection/capture; investigate missing or conflicting evidence. Not a refundable balance.',case_hold_review:'Unresolved case: review holds before any release.',delivery_hold_review:'Fulfillment evidence incomplete: review delivery and return window.',funding_review:'Funding evidence needs review; collection and remittance must not be added together.',journal_review:'Review item totals and accounting postings.'};
