import {isOrderId} from './order-case-client.js';
const kinds=['dispatch','return_pickup'];
export function logisticsPage(data,kind){
 if(!Array.isArray(data)||data.length>51||new Set(data.map(r=>r?.id)).size!==data.length||data.some(r=>!isOrderId(r?.id)||!kinds.includes(r.request_kind)||!Number.isInteger(r.quantity)||r.quantity<1||typeof r.product_name!=='string'||typeof r.order_number!=='string'))throw new Error('Logistics records not confirmed. Refresh.');
 if(kind==='candidates'&&data.some(r=>!isOrderId(r.item_id)||!Array.isArray(r.warehouses)||r.warehouses.length>50||r.warehouses.some(w=>!isOrderId(w?.id)||typeof w.warehouse_name!=='string'||typeof w.city!=='string'||typeof w.postex_mapping_ready!=='boolean')))throw new Error('Warehouse choices not confirmed. Refresh.');
 if(kind==='requests'&&data.some(r=>!['requested','withdrawn'].includes(r.status)||typeof r.item_ready!=='boolean'||typeof r.postex_mapping_ready!=='boolean'||typeof r.order_status!=='string'||typeof r.item_status!=='string'||typeof r.warehouse_name!=='string'||typeof r.city!=='string'))throw new Error('Request status not confirmed. Refresh.');
 if(!['candidates','requests'].includes(kind))throw new Error('Invalid list type.');
 return {rows:data.slice(0,50),next:data.length>50?data[49].id:null};
}
export function requestConfirmed(data,id,status){
 if(!isOrderId(id)||data?.id!==id||data.status!==status||typeof data.replayed!=='boolean')throw new Error('Request state not confirmed. Refresh before retrying.');
 return data;
}
export function requestInput(row,warehouse,id){
 if(!isOrderId(row?.id)||!isOrderId(id)||!kinds.includes(row.request_kind)||!row.warehouses?.some(w=>w.id===warehouse)||!isOrderId(warehouse))throw new Error('Choose an eligible warehouse.');
 return {p_kind:row.request_kind,p_target:row.id,p_warehouse:warehouse,p_request:id};
}
