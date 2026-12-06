'use server';
import { createClient } from '@/lib/supabase/server';
import { getAccount, isActiveCustomer, hasRole, getVendorStatus } from '@/lib/permissions.js';
import { onboardingParams, validateOnboarding } from '@/lib/vendor-onboarding-input';
import { isUuid } from '@/lib/vendor-catalogue-input';
const fail=error=>({success:false,error});
async function context() {
  const db=await createClient();
  const account=await getAccount(db);
  return {db,account,eligible:isActiveCustomer(account)&&!hasRole(account,'vendor')&&!hasRole(account,'superadmin')};
}
function checked(data, account, mustSave=false) {
  if(data?.email!==account.email?.trim().toLowerCase()||data.submissionEnabled!==false||(!data.draft&&mustSave)) return fail('Could not confirm the draft. Reload before retrying.');
  const draft=data.draft;
  if(draft!==null&&(!isUuid(draft?.id)||!Number.isSafeInteger(draft.revision)||draft.revision<1||Object.keys(validateOnboarding(draft)).length)) return fail('Saved draft could not be validated. Contact support.');
  return {success:true,email:data.email,draft,submissionEnabled:false};
}
export async function loadVendorOnboarding() {
  try {
    const {db,account,eligible}=await context();
    if(await getVendorStatus(db,account)==='active') return {success:true,approved:true};
    if(!eligible) return fail('Sign in with an eligible, email-verified customer account.');
    const {data,error}=await db.rpc('get_vendor_onboarding_draft');
    if(error) return fail('Business draft service unavailable. Contact support or try again later.');
    return checked(data,account);
  } catch {return fail('Could not load your business draft.');}
}
export async function saveVendorOnboarding(input,revision) {
  let params;
  try {params=onboardingParams(input,revision);} catch(e) {return fail(e.message);}
  try {
    const {db,account,eligible}=await context();
    if(!eligible) return fail('Eligible verified customer account required.');
    const {data,error}=await db.rpc('save_vendor_onboarding_draft',params);
    if(error) return fail(error.code==='40001'?'Your draft changed or was already saved. Reload before retrying.':'Save not confirmed. Reload to check the saved draft before retrying.');
    return checked(data,account,true);
  } catch {return fail('Save not confirmed. Reload before retrying.');}
}
