'use server';

import { createClient } from '@/lib/supabase/server';
import { getAccount, isAuthorizedSuperAdmin } from '@/lib/permissions.js';

async function requireAdmin(supabase) {
  const account = await getAccount(supabase);
  return isAuthorizedSuperAdmin(account) ? account : null;
}

async function selectRows(supabase, table, columns = '*', newestFirst = false) {
  let query = supabase.from(table).select(columns);
  if (newestFirst) query = query.order('created_at', { ascending: false });
  const { data, error } = await query;
  if (error || !Array.isArray(data)) throw new Error(`Unable to load ${table}.`);
  return data;
}

function mapStatus(value) {
  if (typeof value !== 'string' || !value) return 'Unknown';
  return value === 'pending_admin' ? 'Pending' : value.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
}

export async function fetchAdminDashboardData() {
  const supabase = await createClient();
  if (!await requireAdmin(supabase)) return null;

  const [profiles, vendors, reviews, categories, inventory, orders, disputes, affiliates, coupons, payouts, gateways, banners] = await Promise.all([
    selectRows(supabase, 'profiles', 'id, full_name, role, status'),
    selectRows(supabase, 'vendors', 'id, store_name, email, account_status, created_at', true),
    selectRows(supabase, 'reviews'),
    selectRows(supabase, 'categories'),
    selectRows(supabase, 'inventory'),
    selectRows(supabase, 'orders'),
    selectRows(supabase, 'disputes'),
    selectRows(supabase, 'affiliates', 'id, full_name, referral_code, status, rank, created_at'),
    selectRows(supabase, 'coupons'),
    selectRows(supabase, 'payouts', 'id, recipient, type, amount, method, status, affiliate_id, created_at'),
    // Never send gateway credentials or configuration secrets to the client.
    selectRows(supabase, 'payment_gateways', 'id'),
    selectRows(supabase, 'banners'),
  ]);

  return {
    users: profiles.map(p => ({ id: p.id, name: p.full_name || '—', email: null, role: p.role,
      status: ['approved', 'active'].includes(p.status) ? 'Active' : mapStatus(p.status) })),
    vendorApps: vendors.map(v => ({ id: v.id, storeName: v.store_name, email: v.email, status: mapStatus(v.account_status) })),
    reviews, categories, inventory, orders, disputes, affiliates, coupons, payouts, gateways, banners,
  };
}

export async function approveVendorAction() {
  return unavailableAdminMutation('Vendor approval requires the verified vendor request review workflow.');
}

async function unavailableAdminMutation(message) {
  try {
    const supabase = await createClient();
    if (!await requireAdmin(supabase)) return { success: false, error: 'Not authorized.' };
    return { success: false, error: message };
  } catch {
    return { success: false, error: 'Could not verify administrator access.' };
  }
}

export async function resolveDisputeAction() {
  return unavailableAdminMutation('Dispute resolution requires a verified resolution and refund workflow.');
}

export async function releasePayoutAction() {
  return unavailableAdminMutation('Payout release requires verified settlement and disbursement.');
}

// Narrow overview read: avoid loading unrelated tables or payout account details.
export async function fetchSuperAdminOverview() {
  const supabase = await createClient();
  if (!await requireAdmin(supabase)) return null;
  const [vendors, payouts] = await Promise.all([
    selectRows(supabase, 'vendors', 'id, store_name, country, account_status, created_at', true),
    selectRows(supabase, 'payouts', 'id, recipient, type, amount, status, created_at', true),
  ]);
  return {
    applications: vendors.filter(v => v.account_status === 'pending_admin').map(v => ({
      id: v.id, name: v.store_name || 'Unnamed store', type: 'Vendor',
      country: v.country || 'Unknown', date: v.created_at?.slice(0, 10) || 'Unknown',
      avatar: (v.store_name || '?').slice(0, 2).toUpperCase(),
    })),
    payouts: payouts.map(p => ({
      id: p.id, recipient: p.recipient, type: p.type, amount: p.amount,
      due: 'Unverified', status: mapStatus(p.status),
    })),
  };
}
