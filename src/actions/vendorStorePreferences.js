'use server';
import { createClient } from '@/lib/supabase/server';
import { getAccount, getVendorStatus } from '@/lib/permissions.js';
import { storeParams, storeSnapshot } from '@/services/vendor/catalogue';
import { storePreferences } from '@/services/vendor/store-preferences.mjs';
import { diagnose } from '@/lib/vendor-operation-diagnostic';
const fail = error => ({success:false,error});
async function session() {
  const db=await createClient();
  const account=await getAccount(db);
  return account && await getVendorStatus(db,account)==='active' ? {db,id:account.id} : null;
}
function snapshot(data,s,params) {
  if (Array.isArray(data)) { if(data.length!==1) throw Error(); data=data[0]; }
  if (!data || typeof data!=='object' || ('vendor_id' in data && data.vendor_id!==s.id)) throw Error();
  const {preferences,...base}=data;
  const checked=storePreferences(preferences);
  const settings=storeSnapshot(base,params);
  if (params && settings.revision!==params.p_revision+1) throw Error();
  if(typeof data.biography!=='string'||typeof data.publishSupport!=='boolean')throw Error();
  return {...settings,preferences:checked,slug:data.slug||'',biography:data.biography,publishSupport:data.publishSupport};
}
export async function getExtendedStoreSettings() {
  try {
    const s=await session(); if(!s) return fail('An active vendor account is required.');
    const {data,error}=await s.db.rpc('cp_store_editor_v3');
    if(error) { diagnose('store.v2.read',error,'database'); return fail('Could not load store settings.'); }
    return {success:true,settings:snapshot(data,s)};
  } catch(error) { diagnose('store.v2.read',error,'invalid_response'); return fail('Store settings response could not be verified.'); }
}
export async function saveExtendedStoreSettings(input) {
  try {
    let params,preferences;
    try {
      const {preferences:raw,...base}=input;
      if(typeof base.slug!=='string'||base.slug.length>100||!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(base.slug))throw Error('Use lowercase letters, numbers and single hyphens for the store URL.');
      if(typeof base.biography!=='string'||base.biography.length>500||/[\x00-\x1f]/.test(base.biography)||typeof base.publishSupport!=='boolean')throw Error('Check your biography and support preferences.');
      params={...storeParams(base),p_slug:base.slug,p_biography:base.biography.trim(),p_publish:base.publishSupport};
      preferences=storePreferences(raw);
    } catch(error) { return fail(error.message || 'Invalid store settings.'); }
    const s=await session(); if(!s) return fail('An active vendor account is required.');
    const {data,error}=await s.db.rpc('cp_store_save_v3',{...params,p_preferences:preferences});
    if(error) {
      diagnose('store.v2.save',error,'database');
      if(error.code==='23505')return fail('This store URL is already taken.');
      return fail(error.code==='40001'?'Settings changed. Reload before retrying.':'Save not confirmed. Reload before retrying.');
    }
    const settings=snapshot(data,s,params);
    if(settings.slug!==params.p_slug||settings.biography!==params.p_biography||settings.publishSupport!==params.p_publish)throw Error();
    if(Object.keys(preferences).some(k=>settings.preferences[k]!==preferences[k])) throw Error();
    return {success:true,settings};
  } catch(error) { diagnose('store.v2.save',error,'invalid_response'); return fail('Save not confirmed. Reload before retrying.'); }
}
