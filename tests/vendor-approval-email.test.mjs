import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { processNext, validateEnvironment } from '../scripts/vendor-approval-email/worker.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const sql = read('scripts/vendor-approval-email/proposal.sql');
const [header, body] = read('src/emails/vendor-activation.txt').trim().split(/\r?\n\r?\n(.+)/s);
const config = { subject: header.slice(9), body, key: 'fixture', from: 'shop@example.test',
  dashboard: 'https://example.test/vendoradmin' };
const vendor = '10000000-0000-4000-8000-000000000001';
const lease = '10000000-0000-4000-8000-000000000002';
const provider = '10000000-0000-4000-8000-000000000003';
const claim = () => ({ vendor, lease, expires: new Date(Date.now()+120000).toISOString(),
  email: 'verified@example.test', store: 'Test Store' });
const noSend = () => assert.fail('Unexpected provider call');
const accepted = () => Response.json({ id: provider });
function database(data) {
  const outcomes = [];
  let fingerprint;
  let review = false;
  return { outcomes, async rpc(name, args) {
    if (name === 'claim_vendor_approval_email') {
      assert.equal(args, undefined);
      return { data: review || outcomes.at(-1)?.p_result === 'accepted' ? null : data };
    }
    if (name === 'authorize_vendor_approval_email') {
      assert.equal(args.p_vendor, vendor);
      assert.equal(args.p_lease, lease);
      fingerprint ??= args.p_sha256;
      review = fingerprint !== args.p_sha256;
      return { data: review ? 'review' : 'authorized' };
    }
    assert.equal(name, 'finish_vendor_approval_email');
    outcomes.push(args);
    return { data: true };
  } };
}

test('committed approval claim sends the verified recipient, store and dashboard once', async () => {
  const db = database(claim());
  let sends = 0;
  assert.equal(await processNext(db, config, async (url, options) => {
    sends++;
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(options.headers['Idempotency-Key'], 'vendor-approval/' + vendor);
    const email = JSON.parse(options.body);
    assert.deepEqual(email.to, ['verified@example.test']);
    assert.ok(email.text.includes('Test Store') && email.text.includes(config.dashboard));
    assert.equal(email.subject, 'Your CRITICPICK vendor account is active');
    return accepted();
  }), 'accepted');
  assert.deepEqual(db.outcomes, [{ p_vendor: vendor, p_lease: lease, p_provider: provider, p_result: 'accepted' }]);
  assert.equal(await processNext(db, config, noSend), 'empty');
  assert.equal(sends, 1);
});

test('no committed activation or revoked eligibility yields no dispatch', async () => {
  assert.equal(await processNext(database(null), config, noSend), 'empty');
  assert.equal(await processNext(database({ state: 'review' }), config, noSend), 'review');
});

test('unauthorized claim fails before provider access', async () => {
  await assert.rejects(processNext({ rpc: async () => ({ error: { code: '42501' } }) }, config, noSend), /claim denied/);
});

test('transient failure and lost acknowledgement retry the same provider key and payload', async () => {
  const calls = [];
  const db = database(claim());
  const send = async (_, options) => {
    calls.push([options.headers['Idempotency-Key'], options.body]);
    if (calls.length === 1) return new Response(null, { status: 503 });
    if (calls.length === 2) throw new Error('Timed out');
    return accepted();
  };
  for (const expected of ['retry','retry','accepted']) assert.equal(await processNext(db, config, send), expected);
  assert.deepEqual(calls, [calls[0], calls[0], calls[0]]);
});

test('provider refusal and missing acceptance ID never record success', async () => {
  for (const [response, expected] of [[new Response(null, {status:403}), 'review'], [Response.json({}), 'retry']]) {
    const db = database(claim());
    assert.equal(await processNext(db, config, async () => response), expected);
    assert.equal(db.outcomes[0].p_provider, null);
  }
});

test('expired worker cannot dispatch and lost persistence cannot report acceptance', async () => {
  await assert.rejects(processNext(database({ ...claim(), expires: new Date(0).toISOString() }), config, noSend), /expired/);
  const db = { rpc: async name => ({ data: name.startsWith('claim') ? claim()
    : name.startsWith('authorize') ? 'authorized' : false }) };
  await assert.rejects(processNext(db, config, accepted), /not recorded/);
});

test('migration contract binds enqueue to the vendor transaction and restricts dispatch', () => {
  for (const fragment of ['on public.vendor_verification_events',
    "when (current_user = 'criticpick_vendor_executor' and new.event_type = 'vendor_activated')",
    "r.status = 'approved'", "v.verification_status = 'verified'", 'on conflict (vendor_id) do nothing',
    'join auth.users u on u.id = v.user_id', 'u.email_confirmed_at is not null',
    'for update skip locked', "interval '23 hours'", 'and lease = p_lease',
    'enable row level security', 'from public, anon, authenticated;', 'to service_role;']) {
    assert.ok(sql.includes(fragment), fragment);
  }
  assert.ok(sql.includes('where r.id = new.request_id'));
});

test('activation executor can fire the bound definer trigger without outbox or worker grants', () => {
  const trigger = sql.slice(sql.indexOf('create function public.enqueue_vendor_approval_email'),
    sql.indexOf('create function public.claim_vendor_approval_email'));
  assert.match(trigger, /security definer set search_path = ''/);
  assert.match(trigger, /tg_relid <> 'public\.vendor_verification_events'::regclass/);
  assert.match(trigger, /revoke all on function public\.enqueue_vendor_approval_email\(\)\s+from public, anon, authenticated, service_role, criticpick_vendor_executor/);
  assert.doesNotMatch(sql, /grant [^;]+to criticpick_vendor_executor/i);
  assert.match(sql, /and prosecdef and proowner = 'criticpick_vendor_executor'::regrole/);
  assert.ok(sql.includes("'search_path=pg_catalog, pg_temp' = any(proconfig)"));
  assert.ok(sql.includes("pg_has_role(actor,'criticpick_vendor_executor','MEMBER')"));
  assert.ok(sql.includes("has_column_privilege('criticpick_vendor_executor'"));
  assert.ok(sql.includes("p.prosrc ilike '%vendor_activated%'"));
  assert.ok(sql.includes("array['anon','authenticated','service_role','criticpick_vendor_executor']"));
});

test('changed retry payload is held for review before another provider call', async () => {
  const db = database(claim());
  let sends = 0;
  const send = async () => { sends++; return new Response(null, { status: 503 }); };
  assert.equal(await processNext(db, config, send), 'retry');
  assert.equal(await processNext(db, { ...config, subject: 'Changed' }, send), 'review');
  assert.equal(await processNext(db, config, send), 'empty');
  assert.equal(sends, 1);
});

test('fingerprint authorization precedes dispatch and covers the exact UTF-8 body', async () => {
  let digest;
  const db = { async rpc(name, args) {
    if (name.startsWith('claim')) return { data: { ...claim(), store: 'A “quoted” 店' } };
    if (name.startsWith('authorize')) {
      digest = args.p_sha256;
      return { data: 'authorized' };
    }
    return { data: true };
  } };
  assert.equal(await processNext(db, config, async (_, {body}) => {
    assert.equal(digest, createHash('sha256').update(Buffer.from(body)).digest('hex'));
    return accepted();
  }), 'accepted');
});

test('stale lease or elapsed retry deadline at authorization prevents dispatch', async () => {
  for (const decision of ['denied','review',null]) {
    let sends = 0;
    const db = { rpc: async name => ({ data: name.startsWith('claim') ? claim() : decision }) };
    const run = processNext(db, config, async () => { sends++; return accepted(); });
    if (decision === 'review') assert.equal(await run, 'review');
    else await assert.rejects(run, /authorization/);
    assert.equal(sends, 0);
  }
  for (const clause of ['lease = p_lease for update', 'job.due_at <= checked_at',
    "job.first_attempt + interval '23 hours' <= checked_at", 'job.payload_sha256 <> p_sha256']) {
    assert.ok(sql.includes(clause));
  }
});

test('configuration pins both credential destination and dashboard origin', () => {
  const env = { NEXT_PUBLIC_SUPABASE_URL: 'https://tyalwttsquvgccpxqkeo.supabase.co',
    NEXT_PUBLIC_SITE_URL: 'https://shop.criticpick.pk/', RESEND_FROM_EMAIL: 'approval@auth-mail.criticpick.pk',
    RESEND_API_KEY: 'fixture', SUPABASE_SERVICE_ROLE_KEY: 'fixture' };
  validateEnvironment(env);
  for (const [field, value] of [
    ['NEXT_PUBLIC_SUPABASE_URL','https://other.supabase.co'],
    ['NEXT_PUBLIC_SUPABASE_URL',env.NEXT_PUBLIC_SUPABASE_URL + '@example.test'],
    ['NEXT_PUBLIC_SITE_URL','https://shop.criticpick.pk.example.test'],
    ['NEXT_PUBLIC_SITE_URL','http://shop.criticpick.pk'],
    ['NEXT_PUBLIC_SITE_URL',env.NEXT_PUBLIC_SITE_URL + '?redirect=elsewhere'],
    ['RESEND_FROM_EMAIL','Approval <approval@example.test>'],
  ]) assert.throws(() => validateEnvironment({ ...env, [field]: value }), /configuration/);
});

test('one-time operation validates a single audited application and preserves any existing row', () => {
  const backfill = read('scripts/vendor-approval-email/enqueue-awais-co.sql');
  for (const clause of ['into strict target', '961cd13e-66f1-4784-93d8-ddb065fe1b2a',
    'v.id = r.user_id and v.user_id = r.user_id', "r.status = 'approved'", 'v.is_approved',
    "v.account_status = 'active'", "v.verification_status = 'verified'", "v.store_slug = 'awais-co'",
    'and exists', "e.event_type = 'vendor_activated'", 'on conflict (vendor_id) do nothing']) {
    assert.ok(backfill.includes(clause));
  }
  assert.doesNotMatch(backfill, /cp_admin_kyc_activate|\bupdate\b/i);
});
