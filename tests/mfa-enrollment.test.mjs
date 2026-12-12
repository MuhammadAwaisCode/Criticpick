import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthClient } from '@supabase/auth-js';
import { enrollmentResult, factorDecision } from '../src/app/account/mfa/mfa-flow.js';

test('installed Auth SDK enrollment produces a scannable image source without URI double encoding', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100%"><rect fill="#fff" width="100%"/></svg>';
  const auth = new AuthClient({
    url: 'https://offline.invalid', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
    fetch: async (url, options) => {
      assert.equal(String(url), 'https://offline.invalid/factors');
      assert.equal(options.method, 'POST');
      return Response.json({ id: 'factor-one', type: 'totp', totp: { secret: 'JBSWY3DP', uri: 'otpauth://totp/Offline?secret=JBSWY3DP', qr_code: '<?xml version="1.0"?>\n' + svg } });
    },
  });
  const response = await auth.mfa.enroll({ factorType: 'totp' });
  assert.equal(response.error, null);
  assert.ok(response.data.totp.qr_code.startsWith('data:image/svg+xml;utf-8,<?xml'));
  const setup = enrollmentResult(response);
  assert.equal(setup.id, 'factor-one');
  assert.equal(setup.key, 'JBSWY3DP');
  assert.equal(decodeURIComponent(setup.qr.split(',')[1]), '<?xml version="1.0"?>\n' + svg);
  response.data.totp.qr_code = setup.qr;
  assert.equal(enrollmentResult(response).qr, setup.qr);
});

test('only category codes leave the enrollment error path', () => {
  const response = data => enrollmentResult({ data }).issue;
  assert.equal(response({ type: 'phone' }), 'factor_type');
  assert.equal(response({ type: 'totp', id: ' ' }), 'factor_id');
  assert.equal(response({ type: 'totp', id: 'one', totp: { qr_code: '<html></html>' } }), 'setup_material_unavailable');
  assert.deepEqual(enrollmentResult({ error: { code: 'unrecognized', message: 'private' } }), { issue: 'provider_error' });
  assert.deepEqual(factorDecision({ all: [{ id: 'one', factor_type: 'totp', status: 'unverified' }] }), { type: 'restart', id: 'one' });
});

test('manual enrollment survives missing or rejected QR data for the same factor', () => {
  for (const totp of [
    { qr_code: '', secret: 'JBSWY3DP' },
    { qr_code: 'https://offline.invalid/image', uri: 'otpauth://totp/Offline?secret=JBSWY3DP' },
  ]) {
    assert.deepEqual(enrollmentResult({ data: { id: 'one', type: 'totp', totp } }),
      { id: 'one', qr: null, key: 'JBSWY3DP' });
  }
  assert.equal(enrollmentResult({ data: { id: 'one', type: 'totp',
    totp: { uri: 'https://offline.invalid/?secret=JBSWY3DP' } } }).issue, 'setup_material_unavailable');
});
