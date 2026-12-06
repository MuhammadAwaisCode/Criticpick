// Read-only diagnostic. Never prints API messages, order values or secrets.
function pakistanDate(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const part = key => parts.find(x => x.type === key).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
function summarize(status, data) {
  const rows = Array.isArray(data?.dist) ? data.dist : null;
  const nested = rows?.filter(x => x?.trackingResponse && typeof x.trackingResponse === 'object' && !Array.isArray(x.trackingResponse)) ?? [];
  const items = rows?.map(x => x?.trackingResponse ?? x) ?? [];
  const code = String(data?.statusCode ?? '');
  const ok = status === 200 && code === '200';
  const msg = [data?.statusMessage, data?.message, data?.error].filter(x => typeof x === 'string').join(' ');
  let reason = 'UNCLASSIFIED_API_ERROR';
  if (ok) reason = rows === null ? 'INVALID_LIST_SHAPE' : rows.length === 0 ? 'EMPTY_LIST' : 'LIST_RECEIVED';
  else if (status === 401 || status === 403 || /unauthori[sz]ed|forbidden|invalid token|access denied/i.test(msg)) reason = 'AUTH_OR_PERMISSION';
  else if (/no (?:orders?|records?|data|transactions?) (?:found|available|exist)|(?:orders?|records?|data|transactions?) not found/i.test(msg)) reason = 'API_REPORTS_NO_RECORDS';
  else if (/date|fromDate|toDate/i.test(msg)) reason = 'DATE_RELATED_ERROR';
  else if (/orderStatusId|status id|invalid status/i.test(msg)) reason = 'STATUS_FILTER_ERROR';
  else if (status === 429) reason = 'RATE_LIMIT';
  else if (status >= 500) reason = 'SERVER_ERROR';
  const passed = ok && rows !== null;
  return { http_status: status, api_status: /^\d{3}$/.test(code) ? code : null,
    records: rows?.length ?? null, nested_tracking_response: nested.length,
    reference_field: items.some(x => typeof x?.orderRefNumber === 'string'),
    tracking_field: items.some(x => typeof x?.trackingNumber === 'string'),
    amount_field: items.some(x => typeof x?.invoicePayment === 'number' || typeof x?.invoicePayment === 'string'),
    diagnostic: reason, result: passed ? 'PASS' : 'FAIL' };
}
async function main() {
  require('@next/env').loadEnvConfig(process.cwd());
  const token = process.env.POSTEX_API_TOKEN;
  if (!token || !token.trim() || token === 'your_actual_api_token') throw Error('TOKEN_MISSING');
  const now = new Date();
  const fromDate = pakistanDate(new Date(now.getTime() - 86400000));
  const toDate = pakistanDate(now);
  const url = new URL('https://api.postex.pk/services/integration/api/order/v1/get-all-order');
  url.search = new URLSearchParams({orderStatusId: '0', startDate: fromDate, endDate: toDate}).toString();
  const response = await fetch(url, {method: 'GET', headers: {token, Accept: 'application/json'}, redirect: 'error', signal: AbortSignal.timeout(15000)});
  const reader = response.body?.getReader();
  if (!reader) throw Error('EMPTY_BODY');
  let size = 0; const chunks = [];
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) { await reader.cancel(); throw Error('RESPONSE_LIMIT'); }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { console.log(JSON.stringify({checkpoint:'PostEx Order List R3',fromDate,toDate,http_status:response.status,diagnostic:'NON_JSON_RESPONSE',result:'FAIL'},null,2)); process.exitCode = 1; return; }
  const result = summarize(response.status, data);
  console.log(JSON.stringify({checkpoint:'PostEx Order List R3',fromDate,toDate,...result},null,2));
  if (result.result !== 'PASS') process.exitCode = 1;
}
module.exports = {pakistanDate, summarize};
if (require.main === module) main().catch(error => {
  const diagnostic = ['TOKEN_MISSING','EMPTY_BODY','RESPONSE_LIMIT'].includes(error.message) ? error.message : 'CONNECTION_OR_RESPONSE_ERROR';
  console.log(JSON.stringify({checkpoint:'PostEx Order List R3',diagnostic,result:'FAIL'},null,2));
  process.exitCode = 1;
});
