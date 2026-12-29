'use server';

import 'server-only';

import {
  createClient as createIsolatedClient
} from '@supabase/supabase-js';

import {
  createClient as createBrowserSessionClient
} from '@/lib/supabase/server';

import * as permissions from '@/lib/permissions.js';

import {
  verificationDestination
} from '@/lib/email-verification';

import {
  requestNativeAffiliateOtp,
  completeNativeAffiliateLogin
} from '@/services/affiliate/native-auth.mjs';

import {
  nativeAuthEnabled,
  eligibleAccount,
  recordNativeSession,
  verifiedSessionId,
  recordGoogleSession,
  verifiedGoogleSessionId
} from '@/services/affiliate/native-session.mjs';

const denied = () => ({ ok: false });

function isolatedClient(key) {
  return createIsolatedClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    key,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      },
      global: {
        fetch: (url, options) =>
          fetch(url, {
            ...options,
            redirect: 'error'
          })
      }
    }
  );
}

function configured() {
  return (
    nativeAuthEnabled(process.env) &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

async function emptyBrowserSession() {
  const db = (await createBrowserSessionClient());
  const result = await db.auth.getSession();

  return !result.error && !result.data?.session
    ? db
    : null;
}

export async function requestAffiliateEmailOtp(
  email,
  password
) {
  try {
    if (!configured()) return denied();

    if (!await emptyBrowserSession()) {
      return { ok: false, reason: 'session_unavailable' };
    }

    const db = isolatedClient(
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    );

    return await requestNativeAffiliateOtp({
      db,
      email,
      password,
      authorize: async user => {
        const account = await permissions.getAccount(db);

        return (
          account?.id === user.id &&
          account.email === user.email &&
          eligibleAccount(account) === true
        );
      }
    });
  } catch {
    return denied();
  }
}

export async function confirmAffiliateEmailOtp(
  email,
  password,
  token
) {
  try {
    if (!configured()) return denied();

    const browser = await emptyBrowserSession();

    if (!browser) return denied();

    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    const otpDb = isolatedClient(key);
    const passwordDb = isolatedClient(key);

    const admin = isolatedClient(
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const issuer =
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`;

    let destination = null;

    const result = await completeNativeAffiliateLogin({
      otpDb,
      passwordDb,
      email,
      password,
      token,

      complete: async ({ user, session }) => {
        let installationAttempted = false;
        let completed = false;

        try {
          const account =
            await permissions.getAccount(passwordDb);

          const sessionId = await recordNativeSession({
            db: passwordDb,
            admin,
            account,
            user,
            session,
            issuer
          });

          if (!sessionId) return false;

          const target = await verificationDestination(
            passwordDb,
            account,
            'affiliate',
            permissions
          );

          if (![
            '/affiliate-application',
            '/affiliaterdashboard'
          ].includes(target)) {
            return false;
          }

          installationAttempted = true;

          const installed = await browser.auth.setSession({
            access_token: session.access_token,
            refresh_token: session.refresh_token
          });

          if (
            installed.error ||
            installed.data?.user?.id !== user.id
          ) {
            return false;
          }

          const installedId = await verifiedSessionId(
            browser,
            user,
            installed.data.session,
            issuer
          );

          if (installedId !== sessionId) {
            return false;
          }

          const proof = await browser.rpc(
            'cp_affiliate_session_verified_v1'
          );

          if (proof.error || proof.data !== true) {
            return false;
          }

          destination = target;
          completed = true;

          return true;
        } finally {
          if (installationAttempted && !completed) {
            try {
              await browser.auth.signOut({
                scope: 'local'
              });
            } catch {}
          }
        }
      }
    });

    return result.ok && destination
      ? { ok: true, destination }
      : denied();
  } catch {
    return denied();
  }
}


// Explicit user-requested logout, restricted to the current session.
export async function clearAffiliateLoginSession() {
  try {
    const db = (await createBrowserSessionClient());

    const { error } = await db.auth.signOut({
      scope: 'local'
    });

    return { ok: !error };
  } catch {
    return denied();
  }
}


async function currentGoogleAffiliateSession() {
  if (!configured()) return null;

  const db = await createBrowserSessionClient();
  const result = await db.auth.getSession();
  if (result.error || !result.data?.session) return null;

  const account = await permissions.getAccount(db);
  const session = result.data.session;
  const issuer = process.env.NEXT_PUBLIC_SUPABASE_URL + '/auth/v1';

  if (
    !eligibleAccount(account) &&
    (
      !permissions.isActiveCustomer(account) ||
      permissions.hasRole(account, 'superadmin')
    )
  ) return null;

  const sessionId = await verifiedGoogleSessionId(
    db, account, session, issuer
  );

  if (!sessionId) return null;

  return { db, account, session, issuer };
}

function googleRegistrationData(input) {
  if (!input || typeof input !== 'object') return null;

  const sponsor = input.sponsorHint;

  if (
    sponsor != null &&
    (typeof sponsor !== 'string' ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(sponsor))
  ) return null;

  return {
    registration_intent: 'affiliate',
    affiliate_sponsor_hint: sponsor || null
  };
}

export async function requestAffiliateGoogleOtp(registration = null) {
  try {
    const current = await currentGoogleAffiliateSession();
    if (!current) return denied();

    if (!eligibleAccount(current.account)) {
      if (
        !permissions.isActiveCustomer(current.account) ||
        permissions.hasRole(current.account, 'affiliate') ||
        permissions.hasRole(current.account, 'superadmin')
      ) return denied();

      const metadata = googleRegistrationData(registration);

      if (!metadata) {
        return { ok: false, reason: 'invalid_registration' };
      }

      const updated = await current.db.auth.updateUser({
        data: metadata
      });

      if (
        updated.error ||
        updated.data?.user?.id !== current.account.id
      ) return denied();

      const refreshed = await permissions.getAccount(current.db);

      if (
        refreshed?.id !== current.account.id ||
        !eligibleAccount(refreshed)
      ) return denied();
    }

    const otpDb = isolatedClient(
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    );

    const sent = await otpDb.auth.signInWithOtp({
      email: current.account.email,
      options: { shouldCreateUser: false }
    });

    return sent.error
      ? denied()
      : { ok: true, email: current.account.email };
  } catch {
    return denied();
  }
}

export async function confirmAffiliateGoogleOtp(token) {
  if (typeof token !== 'string' || !/^[0-9]{6,10}$/.test(token)) {
    return denied();
  }

  let otpDb;
  let temporarySession = false;

  try {
    const current = await currentGoogleAffiliateSession();
    if (!current || !eligibleAccount(current.account)) return denied();

    const { db, account, session, issuer } = current;

    otpDb = isolatedClient(
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    );

    const verified = await otpDb.auth.verifyOtp({
      email: account.email,
      token,
      type: 'email'
    });

    const user = verified.data?.user;
    temporarySession = Boolean(verified.data?.session);

    if (
      verified.error ||
      !temporarySession ||
      user?.id !== account.id ||
      user.email !== account.email ||
      !user.email_confirmed_at ||
      user.is_anonymous === true ||
      verified.data.session.user?.id !== account.id
    ) return denied();

    const closed = await otpDb.auth.signOut({ scope: 'local' });
    if (closed.error) return denied();

    temporarySession = false;

    const destination = await verificationDestination(
      db, account, 'affiliate', permissions
    );

    if (![
      '/affiliate-application',
      '/affiliaterdashboard'
    ].includes(destination)) return denied();

    const admin = isolatedClient(
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const proof = await recordGoogleSession({
      db,
      admin,
      account,
      user: account,
      session,
      issuer
    });

    return proof
      ? { ok: true, destination }
      : denied();

  } catch {
    return denied();
  } finally {
    if (temporarySession && otpDb) {
      try {
        await otpDb.auth.signOut({ scope: 'local' });
      } catch {}
    }
  }
}
