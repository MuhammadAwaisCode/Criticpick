import test from 'node:test';
import assert from 'node:assert/strict';

import {
  requestNativeAffiliateOtp,
  completeNativeAffiliateLogin
} from '../src/services/affiliate/native-auth.mjs';

const email = 'affiliate@example.com';
const password = 'test-password';

function fixture() {
  const calls = [];

  const user = {
    id: 'test-user',
    email,
    email_confirmed_at: '2026-12-13T00:00:00Z'
  };

  const success = () => ({
    data: {
      user,
      session: {
        user,
        access_token: 'test-access',
        refresh_token: 'test-refresh'
      }
    }
  });

  const passwordDb = {
    auth: {
      signInWithPassword: async () => {
        calls.push('password');
        return success();
      },
      signOut: async options => {
        assert.equal(options.scope, 'local');
        calls.push('password-signout');
        return {};
      },
      signInWithOtp: async input => {
        assert.equal(input.email, email);
        assert.equal(
          input.options.shouldCreateUser,
          false
        );
        calls.push('send-otp');
        return {};
      }
    }
  };

  const otpDb = {
    auth: {
      verifyOtp: async input => {
        assert.equal(input.type, 'email');
        calls.push('verify-otp');
        return success();
      },
      signOut: async options => {
        assert.equal(options.scope, 'local');
        calls.push('otp-signout');
        return {};
      }
    }
  };

  const input = {
    otpDb,
    passwordDb,
    email,
    password,
    token: '012345',
    complete: async () => {
      calls.push('complete');
      return true;
    }
  };

  return {
    calls, user, passwordDb, otpDb, input
  };
}

test('password check precedes native OTP request',
  async () => {
    const f = fixture();

    assert.deepEqual(
      await requestNativeAffiliateOtp({
        db: f.passwordDb,
        email,
        password,
        authorize: async user => {
          assert.equal(user, f.user);
          f.calls.push('authorize');
          return true;
        }
      }),
      { ok: true }
    );

    assert.deepEqual(f.calls, [
      'password',
      'authorize',
      'password-signout',
      'send-otp'
    ]);
  }
);

test('incorrect password prevents OTP request',
  async () => {
    const f = fixture();

    f.passwordDb.auth.signInWithPassword =
      async () => ({
        error: { code: 'invalid_credentials' }
      });

    assert.deepEqual(
      await requestNativeAffiliateOtp({
        db: f.passwordDb,
        email,
        password,
        authorize: async user => {
          assert.equal(user, f.user);
          f.calls.push('authorize');
          return true;
        }
      }),
      { ok: false }
    );

    assert.equal(f.calls.length, 0);
  }
);

test('unconfirmed signup cannot request login OTP', async () => {
  let otpRequests = 0;

  const db = {
    auth: {
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: { code: 'email_not_confirmed' }
      }),
      signInWithOtp: async () => {
        otpRequests++;
        return { error: null };
      }
    }
  };

  const result = await requestNativeAffiliateOtp({
    db,
    email: 'affiliate@example.com',
    password: 'SyntheticTestPassword123!',
    authorize: async () => {
      assert.fail('Unconfirmed account reached authorization');
    }
  });

  assert.equal(result.ok, false);
  assert.equal(otpRequests, 0);
});

test('ineligible or uncertain account never receives OTP',
  async () => {
    for (const authorize of [
      async () => false,
      async () => undefined,
      async () => 'true',
      async () => { throw Error('Unavailable'); }
    ]) {
      const f = fixture();

      assert.deepEqual(
        await requestNativeAffiliateOtp({
          db: f.passwordDb,
          email,
          password,
          authorize
        }),
        { ok: false }
      );

      assert.deepEqual(f.calls, [
        'password',
        'password-signout'
      ]);
    }
  }
);

test('missing eligibility callback prevents authentication',
  async () => {
    const f = fixture();

    assert.deepEqual(
      await requestNativeAffiliateOtp({
        db: f.passwordDb,
        email,
        password
      }),
      { ok: false }
    );

    assert.equal(f.calls.length, 0);
  }
);

test('final authorization requires OTP and password',
  async () => {
    const f = fixture();

    assert.deepEqual(
      await completeNativeAffiliateLogin(f.input),
      { ok: true }
    );

    assert.deepEqual(f.calls, [
      'verify-otp',
      'password',
      'otp-signout',
      'complete'
    ]);
  }
);

test('invalid OTP cannot complete authentication',
  async () => {
    const f = fixture();

    f.otpDb.auth.verifyOtp = async () => ({
      error: { code: 'otp_expired' }
    });

    assert.deepEqual(
      await completeNativeAffiliateLogin(f.input),
      { ok: false }
    );

    assert.equal(f.calls.length, 0);
  }
);

test('valid OTP alone cannot authorize login',
  async () => {
    const f = fixture();

    f.passwordDb.auth.signInWithPassword =
      async () => ({
        error: { code: 'invalid_credentials' }
      });

    assert.deepEqual(
      await completeNativeAffiliateLogin(f.input),
      { ok: false }
    );

    assert.deepEqual(f.calls, [
      'verify-otp',
      'otp-signout'
    ]);
  }
);

test('different account identities are rejected',
  async () => {
    const f = fixture();

    const other = {
      ...f.user,
      id: 'different-user'
    };

    f.passwordDb.auth.signInWithPassword =
      async () => ({
        data: {
          user: other,
          session: {
            user: other,
            access_token: 'test-access',
            refresh_token: 'test-refresh'
          }
        }
      });

    assert.deepEqual(
      await completeNativeAffiliateLogin(f.input),
      { ok: false }
    );

    assert.ok(!f.calls.includes('complete'));
    assert.ok(f.calls.includes('password-signout'));
  }
);

test('failed authorization closes temporary sessions',
  async () => {
    const f = fixture();

    f.input.complete = async () => false;

    assert.deepEqual(
      await completeNativeAffiliateLogin(f.input),
      { ok: false }
    );

    assert.ok(f.calls.includes('password-signout'));
  }
);
