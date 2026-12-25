const uuid =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function nativeAuthEnabled(env) {
  if (
    env.AFFILIATE_PRODUCTION_REF ||
    env.AFFILIATE_NATIVE_AUTH_PRODUCTION_ENABLED === 'true'
  ) {
    return (
      env.AFFILIATE_NATIVE_AUTH_PRODUCTION_ENABLED === 'true' &&
      env.AFFILIATE_PRODUCTION_REF === 'tyalwttsquvgccpxqkeo' &&
      env.NEXT_PUBLIC_SUPABASE_URL ===
        'https://tyalwttsquvgccpxqkeo.supabase.co'
    );
  }

  const ref = env.AFFILIATE_NATIVE_AUTH_STAGING_REF;

  return (
    env.AFFILIATE_NATIVE_AUTH_STAGING_ENABLED === 'true' &&
    typeof ref === 'string' &&
    /^[a-z0-9]{20}$/.test(ref) &&
    ref !== 'tyalwttsquvgccpxqkeo' &&
    env.NEXT_PUBLIC_SUPABASE_URL ===
      `https://${ref}.supabase.co`
  );
}

export function eligibleAccount(account) {
  if (
    typeof account?.id !== 'string' ||
    !uuid.test(account.id) ||
    !account.email_confirmed_at ||
    account.profile?.id !== account.id ||
    account.profile.status !== 'active' ||
    !Array.isArray(account.roles) ||
    account.roles.includes('superadmin')
  ) {
    return false;
  }

  return (
    account.roles.includes('affiliate') ||
    (
      account.user_metadata?.registration_intent ===
        'affiliate' &&
      account.roles.some(
        role => ['customer', 'vendor'].includes(role)
      )
    )
  );
}

export async function verifiedSessionId(
  db,
  user,
  session,
  issuer
) {
  try {
    if (
      !user?.id ||
      !uuid.test(user.id) ||
      session?.user?.id !== user.id ||
      typeof session.access_token !== 'string'
    ) {
      return null;
    }

    const { data, error } =
      await db.auth.getClaims(session.access_token);

    const claims = data?.claims;

    if (
      error ||
      claims?.sub !== user.id ||
      claims.iss !== issuer ||
      claims.role !== 'authenticated' ||
      claims.is_anonymous === true ||
      typeof claims.session_id !== 'string' ||
      !uuid.test(claims.session_id) ||
      !Number.isSafeInteger(claims.exp) ||
      claims.exp <= Math.floor(Date.now() / 1000) ||
      !Array.isArray(claims.amr) ||
      !claims.amr.some(
        entry => entry?.method === 'password'
      ) ||
      claims.amr.some(
        entry => entry?.method === 'recovery'
      )
    ) {
      return null;
    }

    return claims.session_id;
  } catch {
    return null;
  }
}

// Call only after native OTP and password verification.
export async function recordNativeSession({
  db,
  admin,
  account,
  user,
  session,
  issuer
}) {
  try {
    if (
      !eligibleAccount(account) ||
      account.id !== user?.id ||
      account.email !== user.email ||
      !user.email_confirmed_at ||
      typeof user.email !== 'string' ||
      user.is_anonymous === true
    ) {
      return null;
    }

    const sessionId = await verifiedSessionId(
      db, user, session, issuer
    );

    if (!sessionId) return null;

    const saved = await admin.rpc(
      'cp_record_affiliate_session_v1',
      {
        p_user: user.id,
        p_session: sessionId,
        p_email: user.email
      }
    );

    if (saved.error || saved.data !== true) {
      return null;
    }

    const proof = await db.rpc(
      'cp_affiliate_session_verified_v1'
    );

    return !proof.error && proof.data === true
      ? sessionId
      : null;
  } catch {
    return null;
  }
}


// Never infer verification from client state or email confirmation.
export async function hasVerifiedAffiliateSession(db) {
  try {
    const { data, error } = await db.rpc(
      'cp_affiliate_session_verified_v1'
    );

    return !error && data === true;
  } catch {
    return false;
  }
}
