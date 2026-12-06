import 'server-only';
import {readPostexSnapshot} from './postex-contract.mjs';
const valid = data => data && ['provider_records','active_cod_providers','active_warehouses','registered_mappings','matched_codes','unmapped_codes','ready_warehouses'].every(k=>Number.isSafeInteger(data[k])&&data[k]>=0);
export async function loadPostexReadiness(db, runLive=false) {
  const check = codes => db.rpc('cp_admin_postex_mapping_readiness',{p_pickup_codes:codes});
  let baseline;
  try { baseline=await check([]); } catch { return {state:'denied'}; }
  if(baseline.error || !valid(baseline.data)) return {state:'denied'};
  if(!runLive) return {state:'idle',local:baseline.data};
  try {
    const snapshot=await readPostexSnapshot(process.env.POSTEX_API_TOKEN);
    const checked=await check(snapshot.pickupCodes);
    if(checked.error||!valid(checked.data)||checked.data.matched_codes+checked.data.unmapped_codes!==snapshot.pickupCodes.length) return {state:'denied'};
    const {pickupCodes,...safe}=snapshot;
    return {state:'ok',remote:{...safe,registeredAddresses:pickupCodes.length},local:checked.data};
  } catch { return {state:'api_error',local:baseline.data}; }
}
