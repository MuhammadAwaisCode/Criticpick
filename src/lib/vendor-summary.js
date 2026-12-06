const countKeys=['order_count','item_count','processing_items','shipped_items','delivered_items','cancelled_items','open_cases'];
const statuses=new Set(['pending','confirmed','processing','shipped','delivered','delivery_failed','cancelled','return_requested','returned']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validCount=n=>Number.isSafeInteger(n)&&n>=0;
const validDate=d=>typeof d==='string'&&Number.isFinite(Date.parse(d));
export function vendorSummary(data,days){
 if(![7,30,365].includes(days)||!data||data.days!==days||data.currency!=='PKR'||!validDate(data.as_of)||countKeys.some(k=>!validCount(data[k]))||data.order_count>data.item_count||['processing_items','shipped_items','delivered_items','cancelled_items'].reduce((n,k)=>n+data[k],0)>data.item_count||typeof data.merchandise_subtotal!=='string'||!/^\d+\.\d{2}$/.test(data.merchandise_subtotal)||!Array.isArray(data.recent)||data.recent.length>Math.min(10,data.item_count)||data.recent.some(r=>!r||typeof r.id!=='string'||!uuid.test(r.id)||typeof r.order_number!=='string'||typeof r.product_name!=='string'||!validCount(r.quantity)||r.quantity<1||!statuses.has(r.status)||!validDate(r.placed_at))||new Set(data.recent.map(r=>r.id)).size!==data.recent.length) throw new Error('Invalid summary response. Refresh before continuing.');
 return data;
}
export function formatMerchandise(value){
 if(typeof value!=='string'||!/^\d+\.\d{2}$/.test(value)) throw new Error('Invalid subtotal');
 return 'PKR '+value.replace(/\B(?=(\d{3})+\.)/g,',');
}
