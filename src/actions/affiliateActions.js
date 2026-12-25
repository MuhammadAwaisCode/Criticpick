'use server';

import { createClient } from '@/lib/supabase/server';
import { getApprovedAffiliate } from '@/lib/permissions.js';
import { hasVerifiedAffiliateSession } from '@/services/affiliate/native-session.mjs';
import { buildMasterReferralLink } from '@/services/affiliate/master-referral.mjs';
import { fetchPublicProduct, fetchPublicStorefront } from '@/actions/storefrontActions';

// Resolve the affiliate ID from the verified session, never from caller input.
async function getSessionUser(providedId, supabase) {
  if (!await hasVerifiedAffiliateSession(supabase)) {
    return null;
  }

  const user = await getApprovedAffiliate(supabase);
  if (!user) return null;

  if (
    providedId &&
    providedId !== 'CURRENT_USER_ID' &&
    providedId !== 'null' &&
    providedId !== 'undefined' &&
    providedId !== user.id
  ) {
    return null;
  }

  return user;
}

async function getUserId(providedId) {
  const user = await getSessionUser(providedId, await createClient());
  return user?.id ?? null;
}

/* ==========================================================================
   1. DASHBOARD OVERVIEW
   ========================================================================== */
async function readApprovedDirectCount(supabase) {
  try {
    const { data, error } = await supabase.rpc(
      'cp_affiliate_direct_count_v1'
    );

    if (
      error !== null ||
      !Number.isSafeInteger(data) ||
      data < 0
    ) {
      return null;
    }

    return data;
  } catch {
    return null;
  }
}

export async function fetchAffiliateDashboardData(affiliateId) {
  try {
    const supabase = await createClient();
    const user = await getSessionUser(affiliateId, supabase);
    if (!user) return null;

    const [profile, referrals, commissions, analytics] = await Promise.all([
      supabase.from('affiliates').select('id, rank, referral_code').eq('id', user.id).single(),
      readApprovedDirectCount(supabase),
      readOwnedHistory(supabase, 'commissions', user.id, 5),
      readLinkAnalytics(supabase, user.id)
    ]);
    if (profile.error || profile.data?.id !== user.id) return null;
    return {
      profile: { id: profile.data.id, rank: profile.data.rank },
      masterReferralLink: buildMasterReferralLink(
        profile.data.referral_code,
        process.env.NEXT_PUBLIC_SITE_URL
      ),
      directReferralsCount: referrals,
      commissions,
      totalClicks: analytics?.totalClicks ?? null,
      attributionDays: 365
    };
  } catch (err) {
    console.error('fetchAffiliateDashboardData Error:', err);
    return null;
  }
}

/* ==========================================================================
   2. PROFILE & SETTINGS
   ========================================================================== */
export async function fetchAffiliateProfile(affiliateId) {
  try {
    const supabase = await createClient();
    const user = await getSessionUser(affiliateId, supabase);
    if (!user) return null;

    const { data, error } = await supabase
      .from('affiliates')
      .select('id, full_name, phone, country, address, preferred_payout_method')
      .eq('id', user.id)
      .single();

    if (error || !data) return null;
    return data.id === user.id ? { ...data, email: user.email ?? '' } : null;
  } catch {
    return null;
  }
}

export async function updateAffiliateProfile(affiliateId, updateData) {
  try {
    const supabase = await createClient();
    const user = await getSessionUser(affiliateId, supabase);
    if (!user) return { success: false, error: 'User not authenticated' };

    const fields = {
      fullName: 'full_name', phone: 'phone',
      country: 'country', address: 'address'
    };
    if (!updateData || typeof updateData !== 'object' || Array.isArray(updateData)) {
      return { success: false, error: 'Invalid profile data' };
    }
    const updates = {};
    for (const [key, value] of Object.entries(updateData)) {
      if (!Object.hasOwn(fields, key) || typeof value !== 'string' || !value.trim()) {
        return { success: false, error: 'Invalid or restricted profile field' };
      }
      updates[fields[key]] = value.trim();
    }
    if (!Object.keys(updates).length) {
      return { success: false, error: 'No profile changes provided' };
    }

    const { data, error } = await supabase
      .from('affiliates')
      .update(updates)
      .eq('id', user.id)
      .select('id')
      .single();

    if (error || data?.id !== user.id) {
      return { success: false, error: 'Unable to save affiliate profile' };
    }
    return { success: true };
  } catch {
    return { success: false, error: 'Unable to save affiliate profile' };
  }
}

// Enable only after verifying Supabase Auth requires the current password.
export async function changeAffiliatePassword(currentPassword, newPassword) {
  if (process.env.AFFILIATE_PASSWORD_CHANGE_ENABLED !== 'true') {
    return { success: false, error: 'Password changes are unavailable until security configuration is verified.' };
  }
  if (typeof currentPassword !== 'string' || !currentPassword ||
      typeof newPassword !== 'string' || newPassword.length < 8 ||
      currentPassword === newPassword) {
    return { success: false, error: 'Enter a valid current password and a different new password of at least 8 characters.' };
  }
  try {
    const supabase = await createClient();
    const user = await getSessionUser(undefined, supabase);
    if (!user) return { success: false, error: 'Sign in again to change your password.' };
    const { data, error } = await supabase.auth.updateUser({
      current_password: currentPassword, password: newPassword
    });
    if (error || data?.user?.id !== user.id) {
      return { success: false, error: 'Password change failed. Check your current password or sign in again.' };
    }
    return { success: true };
  } catch {
    return { success: false, error: 'Unable to change your password.' };
  }
}

/* ==========================================================================
   3. PRODUCT CATALOG & LINK CREATION
   ========================================================================== */
export async function fetchProducts(after = null) {
  const result = await fetchPublicStorefront(after);
  if (!result.success) throw new Error('Unable to load products');
  return { products: result.products.map(({ id, name, currency, category, price, image }) =>
    ({ id, title: name, currency, category, price, image })), next: result.next };
}

const linkFields = 'id, affiliate_id, product_id, sub_id, slug, url, clicks, created_at';
const productUuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

function promotionUrl(productId, affiliateId, subId) {
  if (typeof productId !== 'string' || !productUuid.test(productId) ||
      typeof subId !== 'string' || subId.length > 100) throw new Error('Invalid promotion');
  const site = new URL(process.env.NEXT_PUBLIC_SITE_URL);
  if (site.username || site.password ||
      (site.protocol !== 'https:' && !(site.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(site.hostname)))) {
    throw new Error('Invalid storefront configuration');
  }
  const url = new URL(`/products/${productId}`, site.origin);
  url.searchParams.set('ref', affiliateId);
  if (subId.trim()) url.searchParams.set('subid', subId.trim());
  return url.href;
}

// A stored slug is safe only when it identifies the same product.
function referralPath(productId, slug) {
  if (typeof productId !== 'string' || !productUuid.test(productId) || typeof slug !== 'string' || slug.length !== 78 || productId.length !== 36) return null;
  const prefix = `prod_${productId}_`;
  return slug.startsWith(prefix) && productUuid.test(slug.slice(prefix.length)) ? `/go/${slug}` : null;
}

export async function createAffiliateLink(affiliateId, productId, subId = '') {
  try {
    const supabase = await createClient();
    const user = await getSessionUser(affiliateId, supabase);
    if (!user) return { success: false, error: 'User not authenticated' };
    if (typeof productId !== 'string' || !productUuid.test(productId.toLowerCase()) ||
        typeof subId !== 'string' || subId.length > 100 || /[\x00-\x1f\x7f]/.test(subId)) {
      return { success: false, error: 'Invalid product or campaign tag' };
    }
    productId = productId.toLowerCase();
    subId = subId.trim();
    const published = await fetchPublicProduct(productId);
    if (!published.success || published.product?.id !== productId) return { success: false, error: 'Product unavailable for promotion' };

    // Validate configured storefront before any write; the database owns link identity.
    const origin = new URL(promotionUrl(productId, user.id, subId)).origin;
    const requestId = crypto.randomUUID();
    const slug = `prod_${productId}_${requestId}`;
    const path = referralPath(productId, slug);
    const { data, error } = await supabase.rpc('cp_create_affiliate_product_link', {
      p_product_id: productId, p_sub_id: subId, p_request_id: requestId
    });
    if (error || !data || typeof data.id !== 'string' || data.id.length !== 36 || !productUuid.test(data.id) || data.affiliate_id !== user.id ||
        data.product_id !== productId || data.sub_id !== subId || data.slug !== slug || data.url !== path) {
      return { success: false, error: 'Unable to verify saved affiliate link' };
    }
    const url = new URL(path, origin).href;
    return { success: true, link: { ...data, url, ...linkWindow(data.created_at, true) }, url };
  } catch {
    return { success: false, error: 'Unable to create affiliate link' };
  }
}

/* ==========================================================================
   4. AFFILIATE LINKS MANAGEMENT
   ========================================================================== */
// A date window is not proof that tracking or purchase attribution is active.
function linkWindow(createdAt, canonical, now = Date.now()) {
  const created = typeof createdAt === 'string' ? Date.parse(createdAt) : NaN;
  if (!canonical || !Number.isFinite(created) || created > now) {
    return { expiresAt: null, windowStatus: 'unverified' };
  }
  const expiry = created + 365 * 86400000;
  if (!Number.isFinite(new Date(expiry).getTime())) return { expiresAt: null, windowStatus: 'unverified' };
  return { expiresAt: new Date(expiry).toISOString(), windowStatus: now >= expiry ? 'expired' : 'within_window' };
}

export async function fetchAffiliateLinks(affiliateId) {
  const supabase = await createClient();
  const user = await getSessionUser(affiliateId, supabase);
  if (!user) throw new Error('Unauthorized');
  const { data, error } = await supabase.from('affiliate_links')
    .select(`${linkFields}, products(title, price)`)
    .eq('affiliate_id', user.id).order('created_at', { ascending: false });
  if (error || !Array.isArray(data) || data.some(row => row?.affiliate_id !== user.id)) {
    throw new Error('Unable to load affiliate links');
  }
  return data.map(row => {
    let url = '';
    try {
      const expected = promotionUrl(row.product_id, user.id, row.sub_id ?? '');
      const path = referralPath(row.product_id, row.slug);
      if (path && (row.url === path || row.url === expected)) {
        url = new URL(path, new URL(expected).origin).href;
      } else if (row.url === expected) {
        url = expected; // Preserve valid legacy direct links without inventing attribution.
      }
    } catch { /* Invalid legacy links remain visible but cannot be copied. */ }
    return { ...row, url, ...linkWindow(row.created_at, Boolean(url && referralPath(row.product_id, row.slug) && new URL(url).pathname === referralPath(row.product_id, row.slug))) };
  });
}

/* ==========================================================================
   5. DIRECT REFERRALS & REFERRAL TREE
   ========================================================================== */
export async function fetchAffiliateMasterReferralLink() {
  try {
    const supabase = await createClient();
    const user = await getSessionUser(undefined, supabase);

    if (!user) return null;

    const { data, error } = await supabase
      .from('affiliates')
      .select('id, referral_code')
      .eq('id', user.id)
      .single();

    if (error || data?.id !== user.id) return null;

    return buildMasterReferralLink(
      data.referral_code,
      process.env.NEXT_PUBLIC_SITE_URL
    );
  } catch {
    return null;
  }
}

export async function fetchDirectReferrals(affiliateId) {
  const supabase = await createClient();
  const user = await getSessionUser(affiliateId, supabase);

  if (!user) throw new Error('Unauthorized');

  const expectedCount = await readApprovedDirectCount(supabase);

  if (expectedCount === null) {
    throw new Error('Unable to verify direct referral count');
  }

  const rows = [];
  let after = null;

  while (true) {
    const { data, error } = await supabase.rpc(
      'cp_affiliate_direct_list_v1',
      { p_after: after }
    );

    if (
      error ||
      !Array.isArray(data) ||
      data.length > 100 ||
      !validDirectRows(data, user.id)
    ) {
      throw new Error('Unable to load direct referrals');
    }

    for (const row of data) {
      if (
        !productUuid.test(row.id) ||
        (after !== null && row.id <= after) ||
        (row.full_name !== null && typeof row.full_name !== 'string') ||
        (row.rank !== null && typeof row.rank !== 'string') ||
        (row.created_at !== null &&
          (typeof row.created_at !== 'string' ||
           !Number.isFinite(Date.parse(row.created_at))))
      ) {
        throw new Error('Invalid direct referral record');
      }

      rows.push(row);
      after = row.id;
    }

    if (rows.length > expectedCount) {
      throw new Error('Direct referral count changed; retry');
    }

    if (data.length < 100) break;
  }

  if (rows.length !== expectedCount) {
    throw new Error('Incomplete direct referral records');
  }

  return rows
    .sort((a, b) =>
      (Date.parse(b.created_at) || 0) -
      (Date.parse(a.created_at) || 0)
    )
    .map(({ id, full_name, rank, created_at }) => ({
      id, full_name, rank, created_at
    }));
}

function validDirectRows(rows, parentId) {
  const seen = new Set([parentId]);
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || !row.id || seen.has(row.id) || row.parent_id !== parentId) return false;
    seen.add(row.id);
  }
  return true;
}

export async function fetchReferralTree(affiliateId) {
  try {
    const supabase = await createClient();
    const user = await getSessionUser(affiliateId, supabase);

    if (!user) return null;

    const activeId = user.id;

    const root = await supabase
      .from('affiliates')
      .select('id, full_name, rank, sales_volume')
      .eq('id', activeId)
      .single();

    if (
      root.error ||
      root.data?.id !== activeId ||
      (root.data.full_name !== null &&
        typeof root.data.full_name !== 'string') ||
      (root.data.rank !== null &&
        typeof root.data.rank !== 'string')
    ) return null;

    const rows = [];
    const seen = new Set([activeId]);

    let after = null;
    let expected = null;

    while (true) {
      const { data, error } = await supabase.rpc(
        'cp_affiliate_referral_tree_v1',
        { p_after: after }
      );

      if (
        error ||
        !data ||
        data.owner_id !== activeId ||
        !Array.isArray(data.rows) ||
        data.rows.length > 100
      ) return null;

      const counts = [
        data.tier1_count,
        data.tier2_count,
        data.total_count
      ];

      if (
        counts.some(n => !Number.isSafeInteger(n) || n < 0) ||
        counts[0] + counts[1] !== counts[2]
      ) return null;

      if (expected === null) {
        expected = counts;
      } else if (
        counts.some((n, i) => n !== expected[i])
      ) {
        return null;
      }

      if (
        data.rows.length !==
        Math.min(100, expected[2] - rows.length)
      ) return null;

      for (const row of data.rows) {
        if (
          !row ||
          typeof row.id !== 'string' ||
          !productUuid.test(row.id) ||
          seen.has(row.id) ||
          (after !== null && row.id <= after) ||
          (row.tier !== 1 && row.tier !== 2) ||
          typeof row.parent_id !== 'string' ||
          (row.full_name !== null &&
            typeof row.full_name !== 'string') ||
          (row.rank !== null &&
            typeof row.rank !== 'string') ||
          (row.created_at !== null &&
            (typeof row.created_at !== 'string' ||
             !Number.isFinite(Date.parse(row.created_at))))
        ) return null;

        seen.add(row.id);
        rows.push(row);
        after = row.id;
      }

      if (rows.length === expected[2]) break;
    }

    const directs = rows.filter(row => row.tier === 1);
    const subPartners = rows.filter(row => row.tier === 2);

    if (
      directs.length !== expected[0] ||
      subPartners.length !== expected[1] ||
      !validDirectRows(directs, activeId)
    ) return null;

    const grouped = new Map(
      directs.map(row => [row.id, []])
    );

    const makeNode = (row, role, children = []) => ({
      id: row.id,
      name: row.full_name || 'Partner',
      role,
      joined: row.created_at
        ? new Date(row.created_at).toLocaleDateString(
            'en-US',
            {
              month: 'short',
              day: '2-digit',
              year: 'numeric'
            }
          )
        : null,
      commissionRate: null,
      salesVolume: null,
      avatar: row.full_name
        ? row.full_name.slice(0, 2).toUpperCase()
        : 'AF',
      children
    });

    for (const row of subPartners) {
      if (!grouped.has(row.parent_id)) return null;

      grouped.get(row.parent_id).push(
        makeNode(row, 'Tier 2 Sub-Partner')
      );
    }

    const ownVolume = root.data.sales_volume;

    return {
      id: 'node-root',
      name: root.data.full_name || 'You',
      role: root.data.rank || 'Rank unavailable',
      salesVolume:
        typeof ownVolume === 'number' ||
        typeof ownVolume === 'string'
          ? ownVolume
          : null,
      avatar: 'YOU',
      children: directs.map(row =>
        makeNode(
          row,
          'Tier 1 Partner',
          grouped.get(row.id)
        )
      )
    };
  } catch {
    return null;
  }
}

/* ==========================================================================
   6. COMMISSIONS, PAYOUTS & ANALYTICS
   ========================================================================== */
// Only session-owned, bounded legacy records; never infer ledger balances from them.
async function readOwnedHistory(supabase, table, affiliateId, limit) {
  const fields = table === 'commissions' ? 'id, affiliate_id, order_id, amount, status, created_at'
    : 'id, affiliate_id, method, amount, status, created_at';
  const { data, error } = await supabase.from(table).select(fields)
    .eq('affiliate_id', affiliateId).order('created_at', { ascending: false, nullsFirst: false })
    .order('id', { ascending: false }).limit(limit);
  const seen = new Set();
  if (error || !Array.isArray(data) || data.length > limit || data.some(row => {
    if (!row || row.affiliate_id !== affiliateId || typeof row.id !== 'string' || !row.id || seen.has(row.id)) return true;
    seen.add(row.id);
    return false;
  })) throw new Error('Unable to load financial records');
  return data.map(({ id, order_id, method, amount, status, created_at }) => table === 'commissions'
    ? { id, order_id, amount, status, created_at }
    : { id, method, amount, status, created_at });
}

export async function fetchCommissionsLog(affiliateId) {
  const supabase = await createClient();
  const user = await getSessionUser(affiliateId, supabase);
  if (!user) throw new Error('Authentication required');
  return readOwnedHistory(supabase, 'commissions', user.id, 100);
}

export async function fetchCommissionsHistory(affiliateId) {
  return fetchCommissionsLog(affiliateId);
}

export async function fetchPayoutHistory(affiliateId) {
  const supabase = await createClient();
  const user = await getSessionUser(affiliateId, supabase);
  if (!user) throw new Error('Unauthorized');
  return readOwnedHistory(supabase, 'payouts', user.id, 100);
}

export async function requestPayout(affiliateId, amount, method, details) {
  try {
    const activeId = await getUserId(affiliateId);
    if (!activeId) return { success: false, error: 'User not authenticated or authorized' };

    // Keep payouts disabled until verified balance, KYC and settlement controls exist.
    return { success: false, error: 'Payout requests are temporarily unavailable pending verification of payout controls.' };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

async function readLinkAnalytics(supabase, affiliateId) {
  const { data, count, error } = await supabase.from('affiliate_links')
    .select('affiliate_id, clicks', { count: 'exact' }).eq('affiliate_id', affiliateId);
  if (error || !Array.isArray(data) || !Number.isSafeInteger(count) || count < 0 || data.some(row => row?.affiliate_id !== affiliateId)) return null;
  let totalClicks = 0;
  for (const row of data) {
    if (!Number.isSafeInteger(row.clicks) || row.clicks < 0) return { totalClicks: null, linksCount: count };
    totalClicks += row.clicks;
  }
  return { totalClicks: data.length === count && Number.isSafeInteger(totalClicks) ? totalClicks : null, linksCount: count };
}

export async function fetchAnalyticsData(affiliateId) {
  const supabase = await createClient();
  const user = await getSessionUser(affiliateId, supabase);
  return user ? readLinkAnalytics(supabase, user.id) : null;
}
