import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getAccount, authorizedDestination } from '../src/lib/permissions-core.js';
import { readVendorReviewQueue, vendorReviewPath } from '../src/lib/vendor-review-queue.js';

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');

test('application summaries follow the request cursor and omit drafts and private fields', async () => {
  const rows = Array.from({ length: 51 }, (_, i) => ({
    id: id(i), vendor_id: id(99), store_name: 'Store', documents: ['private'],
    onboarding_stage: i === 50 ? 'submitted' : 'draft',
  }));
  const calls = [];
  const result = await readVendorReviewQueue({ rpc: async (name, { p_after }) => {
    assert.equal(name, 'cp_admin_kyc_queue');
    calls.push(p_after);
    return { data: p_after === null ? rows.slice(0, 50) : rows.slice(50) };
  } });
  assert.deepEqual(calls, [null, id(49)]);
  assert.deepEqual(result.map(row => row.id), [id(50)]);
  assert.equal(result[0].documents, undefined);
  assert.equal(vendorReviewPath(result[0].id), '/superadmin/vendor-verification?requestId=' + id(50));
  assert.throws(() => vendorReviewPath('invalid'));
  await assert.rejects(readVendorReviewQueue({ rpc: async () => ({ data: rows.slice(0, 50) }) }));
  await assert.rejects(readVendorReviewQueue({ rpc: async () => ({ error: {} }) }));
});

test('cPanel checks the server guard itself; admin permission requires role, RPC and AAL2', async () => {
  const cpanel = source('src/app/seapanel/cpanel/page.js');
  assert.match(cpanel, /await guardPortal\('admin'\);\s*redirect\('\/superadmin'\)/);
  for (const [role, aal, allowed, expected] of [
    [null, null, false, null], ['customer', 'aal2', true, null],
    ['superadmin', 'aal1', true, '/account/mfa'], ['superadmin', 'aal2', false, null],
    ['superadmin', 'aal2', true, '/superadmin'],
  ]) {
    const db = {
      auth: { getUser: async () => ({ data: { user: role && { id: id(1), email_confirmed_at: 'confirmed' } } }),
        mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: aal } }) } },
      rpc: async () => ({ data: allowed }),
      from: table => ({ select: () => ({ eq: () => table === 'profiles'
        ? { single: async () => ({ data: { id: id(1), status: 'active', role } }) }
        : { data: [{ user_id: id(1), roles: { name: role } }] } }) }),
    };
    assert.equal(await authorizedDestination(db, await getAccount(db), 'admin'), expected);
  }
});

test('both Approve controls navigate; final activation remains gated in the centre', () => {
  for (const path of ['src/app/seapanel/page.js', 'src/app/superadmin/page.js']) {
    const page = source(path);
    assert.match(page, /router.push\(vendorReviewPath\(id\)\)/);
    assert.match(page, /onClick=\{\(\) => handle(?:ApproveVendor|ApplicationDecision)\(/);
    assert.doesNotMatch(page, /approveVendorAction|cp_admin_kyc_activate/);
  }
  const centre = source('src/app/superadmin/vendor-verification/page.js');
  for (const guard of ['!isUuid(id)', 'data.id!==id', '!readiness?.ready', 'window.confirm', 'p_revision:detail.revision', 'cp_admin_kyc_activate']) {
    assert.ok(centre.includes(guard));
  }
});
