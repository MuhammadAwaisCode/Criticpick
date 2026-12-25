import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { verificationInput, verificationIntent, verificationDestination, affiliateVerificationRedirect, affiliateApplicationStatus } from '../src/lib/email-verification.js';
import * as permissions from '../src/lib/permissions-core.js';

const account = { id: 'owner', email_confirmed_at: '2026-01-01', profile: { id: 'owner', status: 'active' }, roles: ['customer'] };
const approved = { ...account, roles: ['customer', 'affiliate'] };
function db(row, error = null) {
  return { from(table) {
    assert.equal(table, 'affiliates');
    return { select(fields) { assert.equal(fields, 'id,status'); return { eq(field, id) { assert.equal(field, 'id'); assert.equal(id, 'owner'); return { maybeSingle: async () => ({ data: row, error }) }; } }; } };
  } };
}

test('affiliate email intent and exact same-origin callback preserve other intents', () => {
  assert.equal(verificationIntent('affiliate'), 'affiliate');
  assert.equal(verificationIntent('vendor'), 'vendor');
  assert.equal(verificationIntent('superadmin'), 'customer');
  assert.equal(affiliateVerificationRedirect('https://store.example'), 'https://store.example/auth/callback?role=affiliate');
  assert.deepEqual(verificationInput(' Test@Example.com ', '123456'), { email: 'test@example.com', token: '123456' });
  assert.equal(verificationInput('test@example.com', 'wrong'), null);
});
test('affiliate dashboard destination requires authoritative approved role and row', async () => {
  for (const row of [{ id: 'owner', status: 'pending' }, { id: 'owner', status: 'rejected' }, null, { id: 'foreign', status: 'approved' }]) {
    assert.equal(await verificationDestination(db(row), approved, 'affiliate', permissions), '/affiliate-application');
  }
  assert.equal(await verificationDestination(db({ id: 'owner', status: 'approved' }), account, 'affiliate', permissions), '/affiliate-application');
  assert.equal(await verificationDestination(db({ id: 'owner', status: 'approved' }), approved, 'affiliate', permissions), '/affiliaterdashboard');
  assert.equal(await verificationDestination(db(null, { code: 'denied' }), approved, 'affiliate', permissions), '/affiliate-application');
});
test('unconfirmed, inactive, mismatched or absent account never receives affiliate status or dashboard destination', async () => {
  for (const user of [null, { ...approved, email_confirmed_at: null }, { ...approved, profile: { id: 'foreign', status: 'active' } }, { ...approved, profile: { id: 'owner', status: 'suspended' } }]) {
    assert.equal(await verificationDestination({}, user, 'affiliate', permissions), null);
    assert.equal(await affiliateApplicationStatus({}, user), null);
  }
});
test('status reads only own record, distinguishes recorded decisions and fails closed on missing or foreign evidence', async () => {
  for (const status of ['pending', 'approved', 'rejected', 'suspended']) assert.equal(await affiliateApplicationStatus(db({ id: 'owner', status }), account), status);
  assert.equal(await affiliateApplicationStatus(db(null), account), 'not_found');
  for (const row of [undefined, { id: 'foreign', status: 'approved' }, { id: 'owner', status: 'other' }]) assert.equal(await affiliateApplicationStatus(db(row), account), 'unverified');
  assert.equal(await affiliateApplicationStatus(db(null, { code: 'denied' }), account), 'unverified');
  assert.equal(await affiliateApplicationStatus({ from() { throw Error('unavailable'); } }, account), 'unverified');
});
test('existing customer and vendor verification destinations remain unchanged', async () => {
  assert.equal(await verificationDestination({}, account, 'customer', permissions), '/profile');
  assert.equal(await verificationDestination({}, account, 'vendor', permissions), '/vendor-application');
  assert.equal(await verificationDestination({}, null, 'customer', permissions), null);
});

const callback = await readFile(new URL('../src/app/auth/callback/route.js', import.meta.url), 'utf8');
function callbackHandler(client, actor) {
  const source = callback.replace(/^import .*;$/gm, '').replace('export async function GET', 'async function GET');
  return Function('NextResponse','createClient','getAccount','authorizedDestination','isActiveCustomer','hasRole','verificationDestination', source + '\nreturn GET;')(
    { redirect: url => url.pathname + url.search }, () => client, async () => actor, permissions.authorizedDestination, permissions.isActiveCustomer, permissions.hasRole, verificationDestination);
}
test('affiliate callback requires fresh login after email confirmation and rejects mismatched exchange', async () => {
  let signouts = 0;
  const client = { ...db(null), auth: { exchangeCodeForSession: async () => ({ data: { user: { id: 'owner' } } }), signOut: async options => {
    assert.equal(options.scope, 'local');
    signouts++;
    return { error: null };
  } } };
  const run = callbackHandler(client, account);
  assert.equal(await run({ url: 'https://store.example/auth/callback?role=affiliate&code=synthetic&next=https://evil.example' }), '/signin/affiliater');
  assert.equal(await run({ url: 'https://store.example/auth/callback?role=affiliate' }), '/signin?error=auth-failed');
  assert.equal(signouts, 1);
  assert.equal(await callbackHandler(client, { ...account, id: 'foreign' })({ url: 'https://store.example/auth/callback?role=affiliate&code=synthetic' }), '/signin?error=auth-failed');
  assert.equal(signouts, 2);
  const approvedClient = { ...client, ...db({ id: 'owner', status: 'approved' }) };
  assert.equal(await callbackHandler(approvedClient, approved)({ url: 'https://store.example/auth/callback?role=affiliate&code=synthetic' }), '/signin/affiliater');
  assert.equal(signouts, 3);
});


test('affiliate callback fails closed on logout failure and preserves other portal destinations', async () => {
  let signouts = 0;

  const client = {
    auth: {
      exchangeCodeForSession: async () => ({
        data: { user: { id: 'owner' } }
      }),

      signOut: async () => {
        signouts++;
        return { error: { code: 'logout_failed' } };
      }
    }
  };

  const run = callbackHandler(client, account);

  assert.equal(
    await run({
      url: 'https://store.example/auth/callback?role=affiliate&code=synthetic'
    }),
    '/signin?error=auth-failed'
  );

  assert.equal(signouts, 2);

  assert.equal(
    await run({
      url: 'https://store.example/auth/callback?role=customer&code=synthetic'
    }),
    '/profile'
  );

  assert.equal(
    await run({
      url: 'https://store.example/auth/callback?role=vendor&code=synthetic'
    }),
    '/vendor-application'
  );

  assert.equal(signouts, 2);
});
