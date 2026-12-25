'use server';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getAccount } from '@/lib/permissions.js';
import { hasVerifiedAffiliateSession } from '@/services/affiliate/native-session.mjs';
import { applicationEnabled, submitApplication } from '@/services/affiliate/application';

export async function submitAffiliateApplication(formData) {
  let result = 'unavailable';
  if (applicationEnabled(process.env)) {
    try {
      const db = (await createClient());
      const account = await getAccount(db);

      result = account && await hasVerifiedAffiliateSession(db)
        ? await submitApplication(db, account, formData, process.env)
        : 'denied';
    } catch { result = 'unconfirmed'; }
  }
  redirect('/affiliate-application?submission=' + result);
}
