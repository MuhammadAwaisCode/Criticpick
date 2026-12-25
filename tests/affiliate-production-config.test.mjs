import test from 'node:test';
import assert from 'node:assert/strict';

import {
  nativeAuthEnabled
} from '../src/services/affiliate/native-session.mjs';

import {
  applicationEnabled
} from '../src/services/affiliate/application.js';

const ref = 'tyalwttsquvgccpxqkeo';

const env = {
  AFFILIATE_PRODUCTION_REF: ref,
  NEXT_PUBLIC_SUPABASE_URL:
    'https://' + ref + '.supabase.co'
};

const features = [
  [
    nativeAuthEnabled,
    'AFFILIATE_NATIVE_AUTH_PRODUCTION_ENABLED'
  ],
  [
    applicationEnabled,
    'AFFILIATE_APPLICATION_PRODUCTION_ENABLED'
  ]
];

test('production features require explicit activation', () => {
  for (const [enabled, flag] of features) {
    assert.equal(enabled(env), false);
    assert.equal(enabled({...env, [flag]: 'false'}), false);
    assert.equal(enabled({...env, [flag]: 'true'}), true);
    assert.equal(enabled({...env, [flag]: true}), false);
  }
});

test('incorrect production project and URL fail closed', () => {
  for (const [enabled, flag] of features) {
    const active = {...env, [flag]: 'true'};

    for (const invalid of [
      {...active, AFFILIATE_PRODUCTION_REF: ''},
      {...active, AFFILIATE_PRODUCTION_REF: 'wrong'},
      {...active, NEXT_PUBLIC_SUPABASE_URL: 'https://evil.example'},
      {...active, NEXT_PUBLIC_SUPABASE_URL: ''},
      {...active, NEXT_PUBLIC_SUPABASE_URL:
        env.NEXT_PUBLIC_SUPABASE_URL + '.evil.example'}
    ]) {
      assert.equal(enabled(invalid), false);
    }
  }
});

test('authentication and application activation remain independent', () => {
  const authOnly = {
    ...env,
    AFFILIATE_NATIVE_AUTH_PRODUCTION_ENABLED: 'true'
  };

  const applicationOnly = {
    ...env,
    AFFILIATE_APPLICATION_PRODUCTION_ENABLED: 'true'
  };

  assert.equal(nativeAuthEnabled(authOnly), true);
  assert.equal(applicationEnabled(authOnly), false);

  assert.equal(nativeAuthEnabled(applicationOnly), false);
  assert.equal(applicationEnabled(applicationOnly), true);
});
