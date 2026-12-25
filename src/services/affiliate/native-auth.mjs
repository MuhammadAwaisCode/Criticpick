const denied = () => ({ ok: false });

function validCredentials(email, password) {
  return (
    typeof email === 'string' &&
    email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
    typeof password === 'string' &&
    password.length > 0 &&
    password.length <= 1024
  );
}

function validSession(result, email) {
  const user = result?.data?.user;
  const session = result?.data?.session;

  return Boolean(
    !result?.error &&
    user?.id &&
    user.email === email &&
    user.email_confirmed_at &&
    user.is_anonymous !== true &&
    session?.user?.id === user.id &&
    session.access_token &&
    session.refresh_token
  );
}

async function closeSession(client) {
  try {
    const result = await client.auth.signOut({
      scope: 'local'
    });

    return !result.error;
  } catch {
    return false;
  }
}

// Requires an isolated server-side Auth client.
// Never persist the temporary password session.
export async function requestNativeAffiliateOtp({
  db,
  email,
  password,
  authorize
}) {
  if (
    typeof email !== 'string' ||
    typeof authorize !== 'function'
  ) return denied();

  email = email.trim().toLowerCase();

  if (!validCredentials(email, password)) {
    return denied();
  }

  let temporarySession = false;

  try {
    const result = await db.auth.signInWithPassword({
      email,
      password
    });

    temporarySession = Boolean(
      result?.data?.session
    );

    // Login OTP requires a confirmed email and valid password.
    if (result.error || !validSession(result, email)) {
      return denied();
    }

    if (await authorize(result.data.user) !== true) {
      return denied();
    }

    if (!await closeSession(db)) {
      return denied();
    }

    temporarySession = false;

    const sent = await db.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false
      }
    });

    if (sent.error) return denied();

    return { ok: true };
  } catch {
    return denied();
  } finally {
    if (temporarySession) {
      await closeSession(db);
    }
  }
}

// Both clients must be isolated server-side clients.
// complete() must persist trusted authorization proof
// and establish the final browser session.
export async function completeNativeAffiliateLogin({
  otpDb,
  passwordDb,
  email,
  password,
  token,
  complete
}) {
  if (typeof email !== 'string') return denied();

  email = email.trim().toLowerCase();

  if (
    !validCredentials(email, password) ||
    typeof token !== 'string' ||
    !/^[0-9]{6,10}$/.test(token) ||
    typeof complete !== 'function' ||
    !otpDb ||
    !passwordDb ||
    otpDb === passwordDb
  ) {
    return denied();
  }

  let otpSession = false;
  let passwordSession = false;
  let completed = false;

  try {
    const verified = await otpDb.auth.verifyOtp({
      email,
      token,
      type: 'email'
    });

    otpSession = Boolean(verified?.data?.session);

    if (!validSession(verified, email)) {
      return denied();
    }

    const authenticated =
      await passwordDb.auth.signInWithPassword({
        email,
        password
      });

    passwordSession = Boolean(
      authenticated?.data?.session
    );

    if (
      !validSession(authenticated, email) ||
      authenticated.data.user.id !==
        verified.data.user.id
    ) {
      return denied();
    }

    if (!await closeSession(otpDb)) {
      return denied();
    }

    otpSession = false;

    const result = await complete({
      user: authenticated.data.user,
      session: authenticated.data.session
    });

    completed = result === true;

    return completed ? { ok: true } : denied();
  } catch {
    return denied();
  } finally {
    if (otpSession) {
      await closeSession(otpDb);
    }

    if (passwordSession && !completed) {
      await closeSession(passwordDb);
    }
  }
}
