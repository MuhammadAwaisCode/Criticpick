'use server';
import {createClient} from '@/lib/supabase/server';
import {getAccount,getVendorStatus} from '@/lib/permissions';
import {vendorSection,changePassword} from '@/services/vendor/account-settings';

async function session() {
  const db = await createClient();
  const account = await getAccount(db);
  if (!account || await getVendorStatus(db,account) !== 'active') throw Error();
  return {db,account};
}
function verified(data, actor, section) {
  if (data?.vendor_id !== actor || data.section !== section || !Number.isSafeInteger(data.revision) ||
      data.revision < 0 || !data.fields || Array.isArray(data.fields) || typeof data.fields !== 'object') throw Error();
  const fields = data.revision === 0 && !Object.keys(data.fields).length ? {} : vendorSection(section,data.fields);
  return {success:true, revision:data.revision, fields};
}
export async function readAccountSection(section) {
  try {
    if (!['profile','seo','policies'].includes(section)) throw Error();
    const {db,account} = await session();
    const {data,error} = await db.rpc('cp_vendor_account_section',{p_section:section});
    if (error) throw Error();
    return verified(data,account.id,section);
  } catch {return {success:false,error:'Saved settings could not be loaded.'};}
}
export async function saveAccountSection(section,revision,input) {
  try {
    if (!Number.isSafeInteger(revision) || revision < 0) throw Error();
    const fields = vendorSection(section,input);
    const {db,account} = await session();
    const {data,error} = await db.rpc('cp_vendor_save_account_section',{p_section:section,p_revision:revision,p_fields:fields});
    if (error?.code === '40001') return {success:false,error:'Settings changed. Reload before saving.'};
    if (error) throw Error();
    const receipt = verified(data,account.id,section);
    if (receipt.revision !== revision+1 || Object.keys(fields).some(key=>fields[key] !== receipt.fields[key])) throw Error();
    return receipt;
  } catch {return {success:false,error:'Settings could not be validated or saved. Reload before retrying.'};}
}
export async function changeVendorPassword(current,password,confirmation) {
  try {
    const {db,account} = await session();
    return await changePassword(db,account.id,current,password,confirmation);
  } catch {return {success:false,error:'Verify your Vendor session and retry.'};}
}
export async function readVendorAvatar() {
  try {
    const {db,account} = await session();
    const {data,error} = await db.rpc('cp_vendor_avatar_path');
    if (error || data !== null && (typeof data !== 'string' || !data.startsWith(account.id+'/'))) throw Error();
    return {success:true,path:data};
  } catch {return {success:false,error:'Profile photo storage is unavailable.'};}
}

export async function requestVendorEmailChange(email) {
  try {
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return {success:false,error:'Enter a valid email address.'};
    }
    // Enable only after confirming Auth requires confirmation at both addresses.
    if (process.env.VENDOR_SECURE_EMAIL_CHANGE_ENABLED !== 'true') {
      return {success:false,error:'Verified email change has not been configured.'};
    }
    const {db,account} = await session();
    if (email.toLowerCase() === account.email?.toLowerCase()) return {success:false,error:'Enter a different email address.'};
    const level = await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if (level.error || !['aal1','aal2'].includes(level.data?.currentLevel) ||
        level.data.currentLevel !== level.data.nextLevel) throw Error();
    const {data,error} = await db.auth.updateUser({email});
    if (error || data?.user?.id !== account.id || data.user.email !== account.email ||
        data.user.new_email?.toLowerCase() !== email.toLowerCase()) throw Error();
    return {success:true,pending:true};
  } catch {return {success:false,error:'Email change request could not be confirmed. Verify your session.'};}
}
