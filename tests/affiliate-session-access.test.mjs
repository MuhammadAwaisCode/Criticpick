import test from 'node:test';
import assert from 'node:assert/strict';

import {
  hasVerifiedAffiliateSession
} from '../src/services/affiliate/native-session.mjs';

test('only exact database session proof authorizes access',
  async () => {
    const db = {
      rpc: async (name, args) => {
        assert.equal(
          name,
          'cp_affiliate_session_verified_v1'
        );
        assert.equal(args, undefined);

        return { data: true, error: null };
      }
    };

    assert.equal(
      await hasVerifiedAffiliateSession(db),
      true
    );
  }
);

test('false, missing and malformed proof deny access',
  async () => {
    for (const data of [
      false, null, undefined, 'true', 1, {}
    ]) {
      assert.equal(
        await hasVerifiedAffiliateSession({
          rpc: async () => ({ data })
        }),
        false
      );
    }
  }
);

test('database errors cannot authorize access',
  async () => {
    const db = {
      rpc: async () => ({
        data: true,
        error: { code: '42501' }
      })
    };

    assert.equal(
      await hasVerifiedAffiliateSession(db),
      false
    );
  }
);

test('unavailable RPC fails closed',
  async () => {
    const db = {
      rpc: async () => {
        throw new Error('Backend unavailable');
      }
    };

    assert.equal(
      await hasVerifiedAffiliateSession(db),
      false
    );
  }
);
