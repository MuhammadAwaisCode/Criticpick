import { parsePhoneNumberFromString } from 'libphonenumber-js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function warehousePage(rows, owner) {
  if (typeof owner !== 'string' || !uuid.test(owner) || !Array.isArray(rows) || rows.length > 50 ||
      rows.some(row => !row || typeof row.id !== 'string' || !uuid.test(row.id) || row.vendor_id !== owner ||
        typeof row.is_active !== 'boolean' || ![row.warehouse_name, row.city].every(value => typeof value === 'string' && value.trim()) ||
        (!Array.isArray(row.requested_markets) || row.requested_markets.some(code=>!destinationMarkets.includes(code)) || new Set(row.requested_markets).size!==row.requested_markets.length) ||
        typeof row.country_code !== 'string' || !warehouseCountries.includes(row.country_code)) ||
      new Set(rows.map(row => row.id.toLowerCase())).size !== rows.length) {
    throw new Error('Warehouse list could not be confirmed.');
  }
  return rows;
}

export async function readWarehousePage(client, owner, offset = 0) {
  const { data: session, error: authError } = await client.auth.getUser();
  if (authError || !owner || session?.user?.id !== owner) throw new Error('Sign in again to view warehouses.');
  const { data, error } = await client.rpc('cp_warehouse_page_v1', { p_offset: offset });
  if (error) throw new Error('Warehouse list is unavailable.');
  return validSnapshot(data, owner);
}

export function warehousePhone(input, country = 'PK') {
  const number = typeof input === 'string' && parsePhoneNumberFromString(input, { defaultCountry: country, extract: false });
  if (!number || !number.isValid() || number.ext) throw new Error('Enter a valid contact phone number, including the country code for international numbers.');
  return number.number;
}
export const warehouseCountries = 'PK GB US AE SA AU CA RU AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' ');
export const destinationMarkets = ['PK','GB','EU','US','AE','SA','AU','CA','RU'];

export function validSnapshot(data, owner) {
  if (data?.vendor_id !== owner || !Number.isSafeInteger(data.revision) || data.revision < 0) throw new Error('Invalid warehouse snapshot.');
  warehousePage(data.rows, owner);
  if (data.primary_id !== null || data.primary !== null) {
    warehousePage([data.primary],owner);
    if (data.primary.id !== data.primary_id || !data.primary.is_active) throw new Error('Invalid primary warehouse.');
  }
  return data;
}

export async function changeWarehouse(client,owner,operation,id,revision,values={}) {
  const {data:session,error:authError}=await client.auth.getUser();
  if(authError || !owner || session?.user?.id!==owner) throw new Error('Vendor session changed. Reload the page.');
  const {data,error}=await client.rpc('cp_warehouse_change_v1',{p_operation:operation,p_id:id,p_revision:revision,p_data:values});
  if(error?.code==='55006')throw new Error('This location has shipment, dispatch, checkout or courier references. Register a replacement and contact support.');
  if(error) throw new Error(error.code==='40001'?'Warehouse details changed. Refresh before retrying.':'Warehouse change was not confirmed.');
  const row=warehousePage([data?.warehouse],owner)[0];
  if(data.vendor_id!==owner || row.id!==id || data.operation!==operation ||
     typeof data.replayed!=='boolean' || !Number.isSafeInteger(data.revision) ||
     (data.replayed ? operation!=='register'||data.revision<revision : data.revision!==revision+1) ||
     (data.primary_id!==null && (typeof data.primary_id!=='string'||!uuid.test(data.primary_id))) ||
     (operation==='primary' && (data.primary_id!==id || !row.is_active)) ||
     (operation==='deactivate' && (row.is_active || data.primary_id===id)) ||
     (operation==='activate' && !row.is_active)) throw new Error('Warehouse change was not confirmed.');
  for(const [key,value] of Object.entries(values)) {
    if(data.replayed && ['warehouse_name','contact_name','contact_phone'].includes(key)) continue;
    if(key==='requested_markets' ? JSON.stringify([...value].sort())!==JSON.stringify(row[key]) : (value||null)!==(row[key]||null)) throw new Error('Warehouse values were not confirmed.');
  }
  return data;
}
