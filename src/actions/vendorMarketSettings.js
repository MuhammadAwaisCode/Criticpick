'use server';
import {createClient} from '@/lib/supabase/server';
import {getAccount,getVendorStatus} from '@/lib/permissions.js';
import {diagnose} from '@/lib/vendor-operation-diagnostic';
import {validMarket,validRevision,validState,marketSnapshot,requestReceipt,preferenceReceipt} from '@/services/vendor/market-settings.mjs';
const fail=error=>({success:false,error});
async function run(name,params,verify) {
  try {
    const db=await createClient();
    const account=await getAccount(db);
    if(!account || await getVendorStatus(db,account)!=='active') return fail('An active vendor account is required.');
    const {data,error}=await db.rpc(name,params);
    if(error) {
      diagnose(name,error,'database');
      return fail(error.code==='40001'?'Market settings changed. Reload before retrying.':error.code==='42501'?'Market operation is not authorized. Reload to check eligibility.':'Market operation could not be confirmed. Reload before retrying.');
    }
    return {success:true,settings:verify(data)};
  } catch(error) {
    diagnose(name,error,'invalid_response');
    return fail('Market operation could not be confirmed. Reload before retrying.');
  }
}
export async function getVendorMarketSettings() {
  return run('cp_vendor_market_settings_v1',{},marketSnapshot);
}
export async function changeVendorMarket(code,state,request) {
  if(!validMarket(code)||!validState(state)||typeof request!=='boolean') return fail('Invalid market request.');
  return run('cp_vendor_market_request_v1',{p_market:code,p_expected_state:state,p_request:request},data=>requestReceipt(data,code,request));
}
export async function changeVendorPrimaryMarket(code,revision) {
  if(!validMarket(code)||!validRevision(revision)) return fail('Invalid market preference.');
  return run('cp_vendor_primary_market_v1',{p_market:code,p_revision:revision},data=>preferenceReceipt(data,code,revision));
}
