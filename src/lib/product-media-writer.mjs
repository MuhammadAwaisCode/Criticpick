import { createClient } from '@supabase/supabase-js';

const role = 'cp_product_media_writer';
let authClient, session, pending;

function config() {
  if (typeof window !== 'undefined') {
    throw Error('Server only');
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const email = process.env.PRODUCT_MEDIA_WRITER_EMAIL;
  const password = process.env.PRODUCT_MEDIA_WRITER_PASSWORD;
  const id = process.env.PRODUCT_MEDIA_WRITER_ID;

  if (
    !url ||
    new URL(url).origin !==
      'https://tyalwttsquvgccpxqkeo.supabase.co' ||
    !key ||
    !email ||
    !password ||
    password.length < 32 ||
    id !== 'efc79c0e-9151-430d-987c-dc090c4e9b66'
  ) {
    throw Error('Media writer configuration unavailable');
  }

  return { url, key, email, password, id };
}

function claimsOf(value, id, allowExpired = false) {
  const claims = JSON.parse(
    Buffer.from(
      value.access_token.split('.')[1],
      'base64url'
    ).toString('utf8')
  );

  if (
    claims.sub !== id ||
    claims.role !== role ||
    value.user?.id !== id ||
    !Number.isFinite(claims.exp) ||
    (!allowExpired && claims.exp <= Date.now() / 1000)
  ) {
    throw Error('Unexpected media writer session');
  }

  return claims;
}

async function acquire() {
  const { url, key, email, password, id } = config();

  if (!authClient) {
    authClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      }
    });
  }

  if (
    session &&
    claimsOf(session, id, true).exp >
      Date.now() / 1000 + 120
  ) {
    return session;
  }

  const result = session?.refresh_token
    ? await authClient.auth.refreshSession({
        refresh_token: session.refresh_token
      })
    : await authClient.auth.signInWithPassword({
        email, password
      });

  if (result.error || !result.data?.session) {
    throw Error('Media writer authentication failed');
  }

  claimsOf(result.data.session, id);
  session = result.data.session;
  return session;
}

export async function getProductMediaWriter() {
  if (!pending) {
    pending = acquire()
      .catch(() => {
        session = undefined;
        throw Error('Media writer authentication unavailable');
      })
      .finally(() => {
        pending = undefined;
      });
  }

  const current = await pending;
  const { url, key } = config();

  return createClient(url, key, {
    accessToken: async () => current.access_token
  });
}
