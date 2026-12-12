import { createClient } from '@supabase/supabase-js';

// Server-side only. Never import from a client component.
const writerId = '4f322e53-cd21-4c17-a0df-4bca8e127113';
const role = 'cp_store_asset_writer';
let authClient, session, pending;

function config() {
  if (typeof window !== 'undefined') throw Error('Server only');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const email = process.env.VENDOR_STORE_ASSET_WRITER_EMAIL;
  const encoded = process.env.VENDOR_STORE_ASSET_WRITER_PASSWORD_B64;
  if (!url || new URL(url).origin !== 'https://tyalwttsquvgccpxqkeo.supabase.co' || !key || !email || !encoded) throw Error('Writer configuration unavailable');
  const password = Buffer.from(encoded, 'base64').toString('utf8');
  if (password.length < 32) throw Error('Invalid writer configuration');
  return { url, key, email, password };
}

function claimsOf(value, allowExpired = false) {
  const claims = JSON.parse(Buffer.from(value.access_token.split('.')[1], 'base64url').toString('utf8'));
  if (claims.sub !== writerId || claims.role !== role || value.user?.id !== writerId || !Number.isFinite(claims.exp) || (!allowExpired && claims.exp <= Date.now() / 1000)) throw Error('Unexpected writer session');
  return claims;
}

async function acquire() {
  const { url, key, email, password } = config();
  if (!authClient) authClient = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  if (session && claimsOf(session, true).exp > Date.now() / 1000 + 120) return session;
  const result = session?.refresh_token
    ? await authClient.auth.refreshSession({ refresh_token: session.refresh_token })
    : await authClient.auth.signInWithPassword({ email, password });
  if (result.error || !result.data?.session) throw Error('Writer authentication failed');
  claimsOf(result.data.session);
  session = result.data.session;
  return session;
}

export async function getStoreAssetWriter() {
  if (!pending) pending = acquire().catch(() => { session = undefined; throw Error('Writer authentication unavailable'); }).finally(() => { pending = undefined; });
  const current = await pending;
  const { url, key } = config();
  // Use only the scoped access token; Supabase validates its signature.
  return createClient(url, key, { accessToken: async () => current.access_token });
}

// For the standalone cleanup process only, never per web request.
export async function closeStoreAssetWriter() {
  if (authClient && session) {
    try {
      const result = await authClient.auth.signOut({ scope: 'local' });
      if (result.error) throw Error('Writer session cleanup not confirmed');
    } finally { session = undefined; authClient = undefined; }
  }
}
