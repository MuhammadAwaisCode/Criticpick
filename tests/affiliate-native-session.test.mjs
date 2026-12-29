import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import {
  nativeAuthEnabled,
  eligibleAccount,
  recordNativeSession,
  recordGoogleSession
} from '../src/services/affiliate/native-session.mjs';

function fixture() {
  const id = randomUUID();
  const sessionId = randomUUID();

  const issuer =
    'https://abcdefghijklmnopqrst.supabase.co/auth/v1';

  const user = {
    id,
    email: 'affiliate@example.com',
    email_confirmed_at: '2026-12-13T00:00:00Z'
  };

  const account = {
    ...user,
    roles: ['affiliate'],
    profile: { id, status: 'active' }
  };

  const session = {
    user,
    access_token: 'test-token'
  };

  const claims = {
    sub: id,
    session_id: sessionId,
    role: 'authenticated',
    iss: issuer,
    exp: Math.floor(Date.now() / 1000) + 300,
    amr: [{ method: 'password' }]
  };

  const calls = [];

  const db = {
    auth: {
      getClaims: async token => {
        assert.equal(token, session.access_token);
        return { data: { claims } };
      }
    },
    rpc: async name => {
      calls.push({ name });
      return { data: true };
    }
  };

  const admin = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: true };
    }
  };

  return {
    db, admin, account, user,
    session, issuer, sessionId, claims, calls
  };
}

test('native auth denies production and unknown projects', () => {
  const ref = 'abcdefghijklmnopqrst';

  assert.equal(nativeAuthEnabled({}), false);

  assert.equal(nativeAuthEnabled({
    AFFILIATE_NATIVE_AUTH_STAGING_ENABLED: 'true',
    AFFILIATE_NATIVE_AUTH_STAGING_REF: ref,
    NEXT_PUBLIC_SUPABASE_URL:
      `https://${ref}.supabase.co`
  }), true);

  const prod = 'tyalwttsquvgccpxqkeo';

  assert.equal(nativeAuthEnabled({
    AFFILIATE_NATIVE_AUTH_STAGING_ENABLED: 'true',
    AFFILIATE_NATIVE_AUTH_STAGING_REF: prod,
    NEXT_PUBLIC_SUPABASE_URL:
      `https://${prod}.supabase.co`
  }), false);
});

test('account eligibility rejects privileged and inactive users', () => {
  const f = fixture();

  assert.equal(eligibleAccount(f.account), true);

  assert.equal(eligibleAccount({
    ...f.account,
    roles: ['superadmin', 'affiliate']
  }), false);

  assert.equal(eligibleAccount({
    ...f.account,
    profile: {
      ...f.account.profile,
      status: 'inactive'
    }
  }), false);
});

test('verified session records exact authenticated identity',
  async () => {
    const f = fixture();

    assert.equal(
      await recordNativeSession(f),
      f.sessionId
    );

    assert.deepEqual(f.calls[0], {
      name: 'cp_record_affiliate_session_v1',
      args: {
        p_user: f.user.id,
        p_session: f.sessionId,
        p_email: f.user.email
      }
    });
  }
);

test('foreign or expired JWT never records proof',
  async () => {
    const f = fixture();

    f.claims.sub = randomUUID();

    assert.equal(await recordNativeSession(f), null);

    f.claims.sub = f.user.id;
    f.claims.exp = 1;

    assert.equal(await recordNativeSession(f), null);
    assert.equal(f.calls.length, 0);
  }
);

test('OTP-only or recovery session cannot record proof',
  async () => {
    const f = fixture();

    f.claims.amr = [{ method: 'otp' }];

    assert.equal(await recordNativeSession(f), null);

    f.claims.amr = [
      { method: 'password' },
      { method: 'recovery' }
    ];

    assert.equal(await recordNativeSession(f), null);
    assert.equal(f.calls.length, 0);
  }
);

test('database rejection and missing proof fail closed',
  async () => {
    const f = fixture();

    f.admin.rpc = async () => ({ data: false });

    assert.equal(await recordNativeSession(f), null);

    f.admin.rpc = async () => ({ data: true });
    f.db.rpc = async () => ({ data: false });

    assert.equal(await recordNativeSession(f), null);
  }
);


function googleFixture() {
  const f = fixture();

  f.user.identities = [{
    provider: 'google',
    user_id: f.user.id,
    identity_data: { email: f.user.email }
  }];

  f.claims.amr = [{
    method: 'oauth',
    timestamp: Math.floor(Date.now() / 1000)
  }];

  return f;
}

test('fresh Google session may record trusted proof', async () => {
  const f = googleFixture();
  assert.equal(await recordGoogleSession(f), f.sessionId);
});

test('Google session is not accepted as password proof', async () => {
  const f = googleFixture();
  assert.equal(await recordNativeSession(f), null);
  assert.equal(f.calls.length, 0);
});

test('password session is not accepted as Google proof', async () => {
  const f = googleFixture();
  f.claims.amr = [{ method: 'password' }];
  assert.equal(await recordGoogleSession(f), null);
  assert.equal(f.calls.length, 0);
});

test('stale Google login cannot record proof', async () => {
  const f = googleFixture();
  f.claims.amr[0].timestamp -= 1800;
  assert.equal(await recordGoogleSession(f), null);
  assert.equal(f.calls.length, 0);
});

test('Google identity email mismatch cannot record proof', async () => {
  const f = googleFixture();
  f.user.identities[0].identity_data.email = 'other@example.com';
  assert.equal(await recordGoogleSession(f), null);
  assert.equal(f.calls.length, 0);
});

test('unrelated OAuth identity cannot record Google proof', async () => {
  const f = googleFixture();
  f.user.identities[0].provider = 'github';
  assert.equal(await recordGoogleSession(f), null);
  assert.equal(f.calls.length, 0);
});
