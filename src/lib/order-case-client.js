const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isOrderId = value => typeof value === 'string' && UUID.test(value);
export function orderPage(data, mode) {
  if (!Array.isArray(data) || data.length > 51 || data.some(row => !isOrderId(row?.id) || (mode !== 'admin' && (!Array.isArray(row.cases) || !Array.isArray(row.shipments) || !isOrderId(row.order_id))))) throw new Error('Invalid order response. Refresh before continuing.');
  if (new Set(data.map(row => row.id)).size !== data.length) throw new Error('Invalid order response.');
  return { rows: data.slice(0, 50), next: data.length > 50 ? data[49].id : null };
}
export function caseNote(value) { return typeof value === 'string' && value.trim().length >= 10 && value.trim().length <= 2000; }
export function decisionOptions(row) {
  if (row.status === 'open') return ['reviewing'];
  if (row.status !== 'reviewing') return [];
  if (row.case_type === 'return') return ['accepted_for_return','declined'];
  if (row.case_type === 'dispute') return ['resolved','declined'];
  return [];
}
export function caseResult(data, id, revision, status) {
  if (!isOrderId(data?.id) || (id && data.id !== id) || (revision != null && data.revision !== revision + 1) || (status && data.status !== status)) throw new Error('Save not confirmed. Refresh before retrying.');
  return data;
}
export function rpcError(error) {
  if(error?.code === '42501') return 'Access denied. Verify your account and session.';
  if(error?.code === '40001') return 'Record changed or access denied. Refresh before retrying.';
  return 'Operation not confirmed. Check eligibility and refresh before retrying.';
}
