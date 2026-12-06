const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const accounts=new Set(['cash_clearing','unallocated_receipts','vendor_held','vendor_payable','platform_fees','tax_payable','refund_payable','courier_payable']);
const validDate=d=>typeof d==='string'&&Number.isFinite(Date.parse(d));
const validAmount=n=>typeof n==='string'&&/^(?:0|[1-9]\d{0,15})\.\d{2}$/.test(n)&&n!=='0.00';
export function financeStatement(data,after=null){
 if(after!==null&&(typeof after!=='string'||!uuid.test(after)))throw new Error('Invalid statement cursor');
 if(!data||data.currency!=='PKR'||!validDate(data.as_of)||typeof data.release_enabled!=='boolean'||!Number.isSafeInteger(data.verified_beneficiaries)||data.verified_beneficiaries<0||!Array.isArray(data.entries)||data.entries.length>51)throw new Error('Invalid finance statement');
 let previous=after;
 const rows=[];
 for(const row of data.entries){
  if(!row||![row.id,row.order_id,row.order_item_id].every(v=>typeof v==='string'&&uuid.test(v))||(previous!==null&&row.id<=previous)||!accounts.has(row.debit_account)||!accounts.has(row.credit_account)||row.debit_account===row.credit_account||!validAmount(row.amount)||!validDate(row.posted_at)||Date.parse(row.posted_at)>Date.parse(data.as_of))throw new Error('Invalid finance entry');
  rows.push({id:row.id,order_id:row.order_id,order_item_id:row.order_item_id,debit_account:row.debit_account,credit_account:row.credit_account,amount:row.amount,posted_at:row.posted_at});
  previous=row.id;
 }
 return {currency:data.currency,as_of:data.as_of,release_enabled:data.release_enabled,verified_beneficiaries:data.verified_beneficiaries,entries:rows.slice(0,50),next:rows.length===51?rows[49].id:null};
}
export function formatLedgerAmount(value){
 if(!validAmount(value))throw new Error('Invalid ledger amount');
 return 'PKR '+value.replace(/\B(?=(\d{3})+\.)/g,',');
}
