'use server';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getAccount } from '@/lib/permissions.js';
import { applicationEnabled, submitApplication } from '@/services/affiliate/application';

export async function submitAffiliateApplication(formData) {
  let result = 'unavailable';
  if (applicationEnabled(process.env)) {
    try {
      const db = createClient();
      result = await submitApplication(db, await getAccount(db), formData, process.env);
    } catch { result = 'unconfirmed'; }
  }
  redirect('/affiliate-application?submission=' + result);
}
