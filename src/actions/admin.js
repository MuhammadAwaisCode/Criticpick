'use server';

import { readVendorReviewQueue } from '@/lib/vendor-review-queue';
import { createClient } from '@/lib/supabase/server';
import { getAccount, isAuthorizedSuperAdmin } from '@/lib/permissions.js';

async function requireAdmin(supabase) {
  const account = await getAccount(supabase);
  return isAuthorizedSuperAdmin(account) ? account : null;
}

async function selectRows(supabase, table, columns, newestFirst = false) {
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

async function visibleCount(db, table) {
  const { count, error } = await db.from(table).select('id', { count: 'exact', head: true });
  if (error || !Number.isSafeInteger(count) || count < 0) throw new Error('Count unavailable.');
  return count;
}

export async function fetchAdminDashboardData() {
  const supabase = await createClient();
  if (!await requireAdmin(supabase)) return null;

  const [users, vendorApps, payouts, categories, affiliates, payoutCount] = await Promise.allSettled([
    selectRows(supabase, 'profiles', 'id,full_name,role,status').then(rows => rows.map(row => ({
      id: row.id, name: row.full_name || 'Unavailable', role: row.role,
      status: row.status === 'active' ? 'Active' : row.status || 'Unknown',
    }))),
    readVendorReviewQueue(supabase),
    selectRows(supabase, 'payouts', 'id,recipient,amount,method,status', true),
    visibleCount(supabase, 'categories'),
    visibleCount(supabase, 'affiliates'),
    visibleCount(supabase, 'payouts'),
  ]);
  const available = result => result.status === 'fulfilled' ? result.value : null;
  return {
    users: available(users), vendorApps: available(vendorApps), payouts: available(payouts),
    payoutCount: available(payoutCount), categories: available(categories), affiliates: available(affiliates),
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
  const [applications, payouts] = await Promise.all([
    readVendorReviewQueue(supabase),
    selectRows(supabase, 'payouts', 'id, recipient, type, amount, status, created_at', true),
  ]);
  return {
    applications: applications.map(app => ({ ...app, avatar: app.name.slice(0, 2).toUpperCase() })),
    payouts: payouts.map(p => ({
      id: p.id, recipient: p.recipient, type: p.type, amount: p.amount,
      due: 'Unverified', status: mapStatus(p.status),
    })),
  };
}
