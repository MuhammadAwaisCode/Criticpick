'use server';
import { createClient } from '@/lib/supabase/server';
import { getAccount } from '@/lib/permissions';
import { reviewMarket } from '@/services/admin/market-requests.mjs';

export async function submitMarketReview(form) {
  try {
    const db = await createClient();
    return await reviewMarket(db, await getAccount(db), form);
  } catch { return {ok:false,error:'Review could not be confirmed. Reload and check the history.'}; }
}
