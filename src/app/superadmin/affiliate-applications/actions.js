'use server';
import { createClient } from '@/lib/supabase/server';
import { getAccount } from '@/lib/permissions';
import { decideAffiliate } from '@/services/affiliate/admin-decision';
import { revalidatePath } from 'next/cache';

export async function submitAffiliateDecision(formData) {
  try {
    const db = (await createClient());
    const result = await decideAffiliate(db, await getAccount(db), formData, process.env);
    if (result.ok) revalidatePath('/superadmin/affiliate-applications');
    return result;
  } catch { return { ok: false, code: 'unconfirmed' }; }
}
