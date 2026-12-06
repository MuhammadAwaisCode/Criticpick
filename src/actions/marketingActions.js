'use server';

import { createClient } from '@/lib/supabase/server';
import { getApprovedAffiliate } from '@/lib/permissions.js';

function count(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') || !String(value).trim()) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

function referralUrl(value, userId) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const site = new URL(process.env.NEXT_PUBLIC_SITE_URL);
    if (site.username || site.password || (site.protocol !== 'https:' &&
        !(site.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(site.hostname)))) return '';
    const target = new URL(value, site.origin);
    if (target.origin !== site.origin || target.username || target.password ||
        !['https:', 'http:'].includes(target.protocol)) return '';
    target.searchParams.set('ref', userId);
    return target.href;
  } catch {
    return '';
  }
}

export async function fetchMarketingAssets(providedUserId) {
  try {
    const supabase = await createClient();
    const user = await getApprovedAffiliate(supabase);
    if (!user?.id || (providedUserId != null &&
        !['CURRENT_USER_ID', 'null', 'undefined', '', user.id].includes(providedUserId))) {
      return { success: false, error: 'User not authenticated' };
    }
    const userId = user.id;

    const [campaigns, banners, coupons] = await Promise.all([
      supabase.from('affiliate_subid_stats').select('sub_id, clicks').eq('user_id', userId),
      supabase.from('marketing_banners').select('id, title, category, size, image_url, target_url')
        .eq('is_active', true).order('created_at', { ascending: false }),
      supabase.from('affiliate_coupons').select('code, usage_count, discount, description')
        .eq('user_id', userId).eq('is_active', true)
    ]);
    if ([campaigns, banners, coupons].some(result => result.error || !Array.isArray(result.data))) {
      throw new Error('Marketing query failed');
    }
    return {
      success: true,
      data: {
        campaigns: campaigns.data.map(item => ({
          subId: item.sub_id,
          clicks: count(item.clicks),
          sales: null,
          conversionRate: null,
          totalRevenue: null,
          commission: null
        })),
        banners: banners.data.map(banner => ({
          id: banner.id,
          title: banner.title,
          category: banner.category || 'General',
          size: banner.size,
          imageUrl: banner.image_url,
          targetUrl: referralUrl(banner.target_url, userId)
        })),
        coupons: coupons.data.map(coupon => {
          const usage = count(coupon.usage_count);
          return {
            code: coupon.code,
            usageCount: usage === null ? null : `${usage} uses`,
            discount: coupon.discount,
            description: coupon.description
          };
        })
      }
    };
  } catch {
    return { success: false, error: 'Failed to fetch marketing assets from the database.' };
  }
}
