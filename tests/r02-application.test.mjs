import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';
import { isAuthorizedSuperAdmin } from '../src/lib/permissions-core.js';

// Bind the same action bodies to offline clients instead of importing Next's session transport.
function actions(file, dependencies) {
  const source = readFileSync(new URL('../src/actions/' + file, import.meta.url), 'utf8');
  const names = [...source.matchAll(/export async function (\w+)\(/g)].map(match => match[1]);
  const body = source.replace(/^import .+;\r?$/gm, '').replaceAll('export async function', 'async function');
  return compileFunction(body + '\nreturn {' + names.join(',') + '};', Object.keys(dependencies))(...Object.values(dependencies));
}

function client(results, actor = 'owner') {
  const calls = [];
  return {
    calls,
    auth: { getUser: async () => ({ data: { user: actor && { id: actor } } }) },
    from(table) {
      const steps = [];
      calls.push({ table, steps });
      const query = { then(resolve, reject) { return Promise.resolve(results(table, steps)).then(resolve, reject); } };
      for (const method of ['select', 'update', 'order', 'limit', 'eq', 'single', 'maybeSingle']) {
        query[method] = (...args) => { steps.push([method, ...args]); return query; };
      }
      return query;
    },
  };
}

const admin = { id: 'admin', roles: ['superadmin'], email_confirmed_at: 'yes',
  profile: { id: 'admin', status: 'active' }, adminAuthorized: true };
function dashboard(db, account = admin) {
  return actions('admin.js', { createClient: () => db, getAccount: () => account, isAuthorizedSuperAdmin,
    readVendorReviewQueue: async () => [] }).fetchAdminDashboardData();
}

test('SeaPanel isolates denied reads, preserves exact visible zero and unknown statuses', async () => {
  const db = client(table => ({
    profiles: { data: [{ id: 'a', status: 'unknown_value' }] },
    payouts: { error: {} }, categories: { count: 0 }, affiliates: { error: {} },
  })[table]);
  const result = await dashboard(db);
  assert.deepEqual(result.vendorApps, []);
  assert.equal(result.users[0].status, 'unknown_value');
  assert.equal(result.payouts, null);
  assert.equal(result.categories, 0);
  assert.equal(result.affiliates, null);
  assert.deepEqual(db.calls.map(c => [c.table, c.steps[0][1]]), [
    ['profiles', 'id,full_name,role,status'], ['payouts', 'id,recipient,amount,method,status'],
    ['categories', 'id'], ['affiliates', 'id'], ['payouts', 'id'],
  ]);
});

test('SeaPanel rejects missing identity, insufficient role or unconfirmed MFA before reads', async () => {
  const db = client(() => assert.fail());
  for (const account of [null, { ...admin, roles: ['customer'] }, { ...admin, adminAuthorized: false }])
    assert.equal(await dashboard(db, account), null);
  assert.equal(db.calls.length, 0);
});

function vendor(db, active = true) {
  return actions('vendorActions.js', { createClient: () => db, getAccount: () => active && { id: 'owner' },
    getVendorStatus: () => active ? 'active' : null });
}
test('Vendor profile reads only the trusted owner and maps the documented KYC status', async () => {
  for (const status of ['verified', undefined, 'unrecognized']) {
    const db = client(() => ({ data: { id: 'v', user_id: 'owner', account_status: 'active', verification_status: status } }));
    const result = await vendor(db).fetchVendorContext();
    assert.equal(result.vendor.verificationStatus, status === 'verified' ? 'verified' : null);
    assert.match(db.calls[0].steps[0][1], /\bverification_status\b/);
    assert.deepEqual(db.calls[0].steps[1], ['eq', 'user_id', 'owner']);
  }
});
test('Vendor profile rejects unauthorized and foreign rows and client KYC updates', async () => {
  const db = client(() => ({ data: { id: 'v', user_id: 'foreign', account_status: 'active' } }));
  assert.ok((await vendor(db, false).fetchVendorContext()).error);
  assert.equal(db.calls.length, 0);
  assert.ok((await vendor(db).fetchVendorContext()).error);
  assert.ok((await vendor(db).updateVendorContextSettings({ verificationStatus: 'verified' })).error);
  assert.equal(db.calls.length, 1);
});

const notices = db => actions('notificationActions.js', { createClient: () => db, diagnose: () => {} });
test('Owner notification page is bounded, nulls last, with independent exact unread count', async () => {
  const db = client((_, steps) => steps[0][2]?.head ? { count: 71 } :
    { data: Array.from({ length: 51 }, (_, id) => ({ id, is_read: false, created_at: null })) });
  const result = await notices(db).fetchNotifications();
  assert.equal(result.data.length, 50);
  assert.equal(result.hasMore, true);
  assert.equal(result.unreadCount, 71);
  for (const call of db.calls) assert.deepEqual(call.steps[1], ['eq', 'user_id', 'owner']);
  assert.deepEqual(db.calls[0].steps.slice(2), [
    ['order', 'created_at', { ascending: false, nullsFirst: false }],
    ['order', 'id', { ascending: false }], ['limit', 51],
  ]);
  assert.deepEqual(db.calls[1].steps[0], ['select', 'id', { count: 'exact', head: true }]);
  assert.deepEqual(db.calls[1].steps[2], ['eq', 'is_read', false]);
});

test('Notification identity conflicts and deletion requests never write', async () => {
  const db = client(() => assert.fail());
  const api = notices(db);
  assert.equal((await api.fetchNotifications('foreign')).success, false);
  assert.equal((await api.markNotificationReadAction(3, 'foreign')).success, false);
  assert.equal((await api.deleteNotificationAction(3)).success, false);
  assert.equal((await api.clearAllNotificationsAction()).success, false);
  assert.equal(db.calls.length, 0);
});

test('Mark read requires a matching, updated owner row', async () => {
  for (const row of [null, { id: 4, is_read: true }, { id: 3, is_read: false }, { id: 3, is_read: true }]) {
    const db = client(() => ({ data: row }));
    const result = await notices(db).markNotificationReadAction(3);
    assert.equal(result.success, row?.id === 3 && row.is_read);
    assert.deepEqual(db.calls[0].steps, [
      ['update', { is_read: true }], ['eq', 'user_id', 'owner'], ['eq', 'id', 3],
      ['select', 'id,is_read'], ['single'],
    ]);
  }
});

test('Notification list and unread count failures remain unavailable', async () => {
  for (const denyCount of [true, false]) {
    const db = client((_, steps) => Boolean(steps[0][2]?.head) === denyCount ? { error: {} } : { count: 0, data: [] });
    assert.equal((await notices(db).fetchNotifications()).success, false);
  }
});
