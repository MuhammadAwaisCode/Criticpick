'use server';

import { createClient } from '@/lib/supabase/server';
import { getAccount, getVendorStatus } from '@/lib/permissions.js';

export async function submitVendorTaxVerification() {
  try {
    const supabase = await createClient();
    const account = await getAccount(supabase);
    if (await getVendorStatus(supabase, account) !== 'active') {
      return { success: false, error: 'An approved vendor account is required.' };
    }
    // Do not accept arbitrary document URLs or perform non-atomic verification writes.
    return { success: false, error: 'Tax verification submission is unavailable until private document storage and verification are configured.' };
  } catch {
    return { success: false, error: 'Could not verify vendor access.' };
  }
}

const VENDOR_COLUMNS = 'id,user_id,contact_name,email,phone,store_name,country,city,created_at,account_status,verification_status,store_slug';
function mapVendor(row) {
  return {
    id: row.id, userId: row.user_id, contactName: row.contact_name,
    email: row.email, phone: row.phone, storeName: row.store_name,
    country: row.country, city: row.city, avatarUrl: null,
    verificationStatus: row.verification_status === 'verified' ? 'verified' : null,
    slug: row.store_slug, joinedDate: row.created_at, accountStatus: row.account_status,
  };
}

async function verifiedVendorAccount(supabase) {
  const account = await getAccount(supabase);
  return await getVendorStatus(supabase, account) === 'active' ? account : null;
}

export async function fetchVendorContext() {
  try {
    const supabase = await createClient();
    const account = await verifiedVendorAccount(supabase);
    if (!account) return { error: 'An approved vendor account is required.' };
    const { data, error } = await supabase.from('vendors').select(VENDOR_COLUMNS)
      .eq('user_id', account.id).eq('account_status', 'active').maybeSingle();
    if (error || !data?.id || data.user_id !== account.id || data.account_status !== 'active') {
      return { error: 'Could not load verified vendor details.' };
    }
    return { vendor: { ...mapVendor(data), loginEmail: account.email ?? null } };
  } catch {
    return { error: 'Could not load vendor details.' };
  }
}

export async function updateVendorContextSettings() {
  return { error: 'Verified account details require a controlled change request.' };
}
