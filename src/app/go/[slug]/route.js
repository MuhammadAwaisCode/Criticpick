import { NextResponse } from 'next/server';
import { publicCatalogueClient } from '@/lib/public-catalogue-client';
import { createClient as createSessionClient } from '@/lib/supabase/server';
import { createClient as createBackendClient } from '@supabase/supabase-js';
import { randomBytes, createHash } from 'node:crypto';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const slugPattern = new RegExp(`^prod_(${uuid})_${uuid}$`);
const tokenPattern = /^[0-9a-f]{64}$/;
const cookieName = '__Host-cp-referral';
const digest = token => createHash('sha256').update(token, 'ascii').digest('hex');

// Production tracking requires the approved project and explicit activation.
function trackingConfiguration(env) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const match = typeof url === 'string' && /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(url);
  if (!match || !env.SUPABASE_SERVICE_ROLE_KEY ||
      (env.AFFILIATE_ATTRIBUTION_DAYS !== undefined && env.AFFILIATE_ATTRIBUTION_DAYS !== '365')) return null;
  const production = match[1] === 'tyalwttsquvgccpxqkeo';

  if (production) {
    if (env.AFFILIATE_TRACKING_ENABLED !== 'true') return null;
  } else {
    if (
      env.AFFILIATE_TRACKING_STAGING_ENABLED !== 'true' ||
      match[1] !== env.AFFILIATE_TRACKING_STAGING_REF
    ) return null;
  }

  return { url, key: env.SUPABASE_SERVICE_ROLE_KEY };
}

function isNavigation(request) {
  const h = request?.headers;
  return request?.method === 'GET' && h?.get('sec-fetch-mode') === 'navigate' &&
    h.get('sec-fetch-dest') === 'document' && h.get('sec-fetch-user') === '?1' &&
    !h.get('purpose') && !h.get('sec-purpose') && !h.get('next-router-prefetch') &&
    !h.get('x-middleware-prefetch');
}

async function recordCandidate(request, response, slug, productId) {
  const config = trackingConfiguration(process.env);
  if (!config || !isNavigation(request)) return;
  // Verified session only. A missing session is a guest; other auth errors do not record.
  const session = await (await createSessionClient()).auth.getUser();
  if (session.error && session.error.name !== 'AuthSessionMissingError') return;
  const actor = session.data?.user?.id ?? null;
  if (session.error && actor || actor !== null &&
      (typeof actor !== 'string' || actor.length !== 36 || !new RegExp(`^${uuid}$`).test(actor))) return;
  const prior = request.cookies.get(cookieName)?.value;
  const previous = typeof prior === 'string' && prior.length === 64 && tokenPattern.test(prior) ? prior : null;
  const fresh = randomBytes(32).toString('hex');
  const backend = createBackendClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (url, options) => fetch(url, { ...options, cache: 'no-store', redirect: 'error' }) },
  });
  const { data, error } = await backend.rpc('cp_record_affiliate_visit_v2', {
    p_slug: slug, p_product_id: productId, p_previous_hash: previous ? digest(previous) : null,
    p_new_hash: digest(fresh), p_actor: actor,
  });
  if (error || !data || data.product_id !== productId) return;
  const value = data.token === 'new' ? fresh : data.token === 'previous' ? previous : null;
  const expiry = typeof data.expires_at === 'string' ? Date.parse(data.expires_at) : NaN;
  const created = typeof data.link_created_at === 'string' ? Date.parse(data.link_created_at) : NaN;
  const now = Date.now();
  const seconds = Math.floor((expiry - now) / 1000);
  if (!value || data.slug !== slug || !Number.isFinite(created) || created > now ||
      expiry - created !== 365 * 86400 * 1000 || !Number.isSafeInteger(seconds) || seconds <= 0 || seconds > 365 * 86400) return;
  response.cookies.set(cookieName, value, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: seconds });
}

export async function GET(request, { params }) {
  let location = '/products';
  const slug = (await params)?.slug;
  const match = typeof slug === 'string' && slug.length === 78 && slug.match(slugPattern);
  if (match) {
    try {
      const { data, error } = await publicCatalogueClient().rpc('cp_resolve_affiliate_product', { p_slug: slug });
      if (!error && data === match[1]) location = `/products/${match[1]}`;
    } catch { /* Invalid or unavailable links fall back to the catalogue. */ }
  }
  const response = new NextResponse(null, {
    status: 302,
    headers: { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
  if (location !== '/products') {
    try { await recordCandidate(request, response, slug, match[1]); }
    catch { /* A tracking failure must not block a valid product redirect. */ }
  }
  return response;
}

// HEAD requests must not create visit evidence.
export async function HEAD(request, context) {
  return GET(request, context);
}
