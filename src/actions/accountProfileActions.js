'use server';
import { createClient } from '@/lib/supabase/server';
import { getAccount, isActiveCustomer } from '@/lib/permissions';
const fields = 'id, role, status, full_name, phone, region, address, created_at';
const failure = error => ({ success:false, error });
async function session() {
  const db = await createClient();
  const user = await getAccount(db);
  if (!isActiveCustomer(user)) return null;
  return {db,user,profile:user.profile};
}
const view = (p,u) => ({name:p.full_name ?? '',email:u.email ?? '',phone:p.phone ?? '',region:p.region ?? '',address:p.address ?? '',createdAt:p.created_at ?? null});
export async function fetchAccountProfile() {
  try { const s = await session(); return s ? {success:true,profile:view(s.profile,s.user)} : failure('Customer access could not be verified.'); }
  catch { return failure('Unable to load profile.'); }
}
export async function updateAccountProfile(input) {
  const allowed = ['name','phone','region','address'];
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== allowed.length || !Object.keys(input).every(k=>allowed.includes(k)) || !allowed.every(k=>typeof input[k]==='string')) return failure('Invalid profile fields.');
  const name=input.name.trim(),phone=input.phone.trim(),region=input.region,address=input.address.trim();
  if (!name || name.length>120 || phone.length>40 || (phone && !/^[+0-9(). -]+$/.test(phone)) || !['PK','AE','SA'].includes(region) || address.length>500) return failure('Check your name, phone, region and address.');
  try {
    const s=await session(); if (!s) return failure('Customer access could not be verified.');
    const patch={full_name:name,phone,region,address};
    const {data,error}=await s.db.from('profiles').update(patch).eq('id',s.user.id).eq('status','active').select(fields).single();
    if (error || data?.id!==s.user.id || data.status!=='active' || !Object.entries(patch).every(([k,v])=>data[k]===v)) return failure('Unable to confirm the profile update.');
    return {success:true,profile:view(data,s.user)};
  } catch { return failure('Unable to save profile.'); }
}
