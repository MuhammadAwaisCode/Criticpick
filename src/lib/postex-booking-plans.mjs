export const isUuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const reference = id => `CP-${id.replaceAll('-', '')}`;
export function isPlanResponse(value, id) {
  return isUuid(id) && value?.id === id && value.reference === reference(id) && typeof value.replayed === 'boolean';
}
const validRow = row => row && isUuid(row.id) && typeof row.order_number === 'string' && typeof row.product_name === 'string' && Number.isSafeInteger(row.quantity) && row.quantity > 0 && ['requested','withdrawn'].includes(row.request_status) && ['eligible','local_mapping_ready','other_plan'].every(k=>typeof row[k]==='boolean') && ((row.internal_reference===null && row.prepared_at===null) || (row.internal_reference===reference(row.id) && typeof row.prepared_at==='string' && Number.isFinite(Date.parse(row.prepared_at))));
export function parsePlanPage(data) {
  if (!Array.isArray(data) || data.length > 51 || !data.every(validRow) || data.some((row,i)=>i>0 && row.id<=data[i-1].id)) return null;
  const rows=data.slice(0,50);
  return {rows,next:data.length===51?rows[49].id:null};
}
export function canPrepare(row) {
  return validRow(row) && row.request_status==='requested' && row.eligible && !row.other_plan && row.internal_reference===null;
}
