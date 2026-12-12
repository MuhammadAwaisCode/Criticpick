export const marketCurrencies = Object.freeze({PK:'PKR',GB:'GBP',EU:'EUR',US:'USD',AE:'AED',SA:'SAR',AU:'AUD',CA:'CAD',RU:'RUB'});
export const marketOrder = Object.freeze(Object.keys(marketCurrencies));
const states = new Set(['not_requested','requested','approved','rejected','withdrawn','suspended']);
export const validMarket = code => typeof code === 'string' && Object.hasOwn(marketCurrencies,code);
export const validRevision = rev => Number.isInteger(rev) && rev >= 0 && rev < 2147483647;
export const validState = state => states.has(state);
export function marketSnapshot(data) {
  if (!data || typeof data !== 'object' || (!Number.isInteger(data.revision) || data.revision < 0 || data.revision > 2147483647) || !validMarket(data.primaryMarket) || data.primaryCurrency !== marketCurrencies[data.primaryMarket] || !Array.isArray(data.markets) || data.markets.length !== marketOrder.length) throw Error('Invalid market response');
  const seen = new Set();
  const markets = data.markets.map(m => {
    if (!m || !validMarket(m.code) || seen.has(m.code) || m.currency !== marketCurrencies[m.code] || typeof m.name !== 'string' || !m.name.trim() || !validState(m.state) || typeof m.commerceEnabled !== 'boolean') throw Error('Invalid market response');
    seen.add(m.code);
    return {code:m.code,name:m.name,currency:m.currency,state:m.state,commerceEnabled:m.commerceEnabled};
  });
  if (data.primaryMarket !== 'PK' && !markets.some(m=>m.code===data.primaryMarket && m.state==='approved')) throw Error('Invalid primary market');
  return {revision:data.revision,primaryMarket:data.primaryMarket,primaryCurrency:data.primaryCurrency,markets};
}
export function requestReceipt(data,code,request) {
  const result=marketSnapshot(data);
  const state=result.markets.find(m=>m.code===code)?.state;
  if (request ? !['requested','approved'].includes(state) : !['withdrawn','not_requested'].includes(state)) throw Error('Unconfirmed market request');
  return result;
}
export function preferenceReceipt(data,code,revision) {
  const result=marketSnapshot(data);
  if(result.primaryMarket!==code || result.revision!==revision+1) throw Error('Unconfirmed market preference');
  return result;
}
