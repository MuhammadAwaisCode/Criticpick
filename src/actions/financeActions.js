'use server';
import { createClient } from '@/lib/supabase/server';
import { readFinancePage } from '@/services/settlement/read';

export async function fetchAdminFinance(after) {
  try { return await readFinancePage((await createClient()),'admin',after); }
  catch { return {ok:false,error:'Financial records could not be verified.'}; }
}
export async function fetchVendorFinance(after) {
  try { return await readFinancePage((await createClient()),'vendor',after); }
  catch { return {ok:false,error:'Financial records could not be verified.'}; }
}
