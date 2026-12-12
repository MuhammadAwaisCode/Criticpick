import { marketCurrencies } from '../services/vendor/market-settings.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const publicId = value => typeof value==='string' && value.length===36 && uuid.test(value);
export function regionalRows(data,market,{after=null,product=null}={}) {
 if (!Object.hasOwn(marketCurrencies,market)||market==='PK'||!Array.isArray(data)||data.length>(product?1:25)) throw Error('Invalid regional catalogue');
 let previous=after;
 for(const row of data){
  if(!row||!publicId(row.id)||(previous&&row.id<=previous)||(product&&row.id!==product)||row.market!==market||
     row.currency!==marketCurrencies[market]||typeof row.name!=='string'||!row.name.trim()||
     (row.description!==null&&typeof row.description!=='string')||typeof row.in_stock!=='boolean'||
     typeof row.price!=='string'||!/^\d{1,8}\.\d{2}$/.test(row.price)||Number(row.price)<=0||
     !Array.isArray(row.image_ids)||!row.image_ids.length||row.image_ids.length>10||!row.image_ids.every(publicId)) throw Error('Invalid regional catalogue record');
  previous=row.id;
 }
 return data;
}
export function escapeHtml(value) {
 return String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
