// Read-only PostEx contract. No token is stored or logged here.
const base = 'https://api.postex.pk/services/integration/api/order/';
const endpoints = ['v2/get-operational-city','v1/get-merchant-address','v1/get-order-types','v1/get-order-status'];
const validText = (v,max) => typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= max && !/[\x00-\x1f\x7f]/.test(v);
const flag = v => typeof v === 'boolean' ? v : typeof v === 'string' && /^(true|false)$/i.test(v) ? v.toLowerCase()==='true' : null;
const unique = values => [...new Set(values)];
async function readRows(fetcher, token, endpoint) {
  const response = await fetcher(base + endpoint, {method:'GET',headers:{token,Accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  if (!response.ok || !response.body) throw new Error('POSTEX_RESPONSE');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8',{fatal:true});
  let bytes=0, body='';
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done) break;
      bytes+=value.byteLength;
      if(bytes>2*1024*1024) throw new Error('POSTEX_RESPONSE_SIZE');
      body+=decoder.decode(value,{stream:true});
    }
    body+=decoder.decode();
  } finally { await reader.cancel().catch(()=>{}); }
  const data=JSON.parse(body);
  if(String(data?.statusCode)!=='200' || !Array.isArray(data.dist) || data.dist.length>10000) throw new Error('POSTEX_CONTRACT');
  return data.dist;
}
export async function readPostexSnapshot(token,fetcher=fetch) {
  if (!validText(token,4096) || token==='your_actual_api_token') throw new Error('POSTEX_CONFIGURATION');
  const [cities,addresses,types,statuses]=await Promise.all(endpoints.map(e=>readRows(fetcher,token,e)));
  if(!cities.length || cities.some(x=>!validText(x?.operationalCityName,200)||flag(x?.isPickupCity)===null||flag(x?.isDeliveryCity)===null)) throw new Error('POSTEX_CITY_CONTRACT');
  if(addresses.length>1000 || addresses.some(x=>!validText(x?.addressCode,150))) throw new Error('POSTEX_ADDRESS_CONTRACT');
  if(!types.length||!statuses.length||types.length>100||statuses.length>100||[...types,...statuses].some(x=>!validText(x,150))) throw new Error('POSTEX_LABEL_CONTRACT');
  const names=rows=>unique(rows.map(x=>x.operationalCityName.toLowerCase()));
  const pickupCodes=unique(addresses.map(x=>x.addressCode));
  if(pickupCodes.length!==addresses.length) throw new Error('POSTEX_DUPLICATE_CODES');
  return {cityRecords:cities.length,distinctCities:names(cities).length,pickupCities:names(cities.filter(x=>flag(x.isPickupCity))).length,deliveryCities:names(cities.filter(x=>flag(x.isDeliveryCity))).length,pickupCodes,orderTypes:unique(types),shipmentStatuses:unique(statuses)};
}
