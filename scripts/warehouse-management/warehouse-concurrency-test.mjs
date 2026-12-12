
import assert from 'node:assert/strict';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import EmbeddedPostgres from 'embedded-postgres';

const root = await mkdtemp(
  join(tmpdir(), 'cp-warehouse-race-')
);

const pg = new EmbeddedPostgres({
  databaseDir: join(root, 'db'),
  user: 'postgres',
  password: randomBytes(32).toString('hex'),
  port: 55439,
  persistent: false,
  authMethod: 'scram-sha-256',
  postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
  onLog: () => {}
});

const owner = '80000000-0000-0000-0000-000000000001';
const wid = '80000000-0000-0000-0000-000000000003';
const oid = '80000000-0000-0000-0000-000000000004';

const clients = [];
let started = false;

const fixture = `
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE ROLE authenticator;

CREATE SCHEMA criticpick_private;

CREATE FUNCTION criticpick_private.session_uid()
RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT current_setting('test.actor', true)::uuid
$$;

CREATE FUNCTION public.cp_catalog_vendor_access(uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT $1 = criticpick_private.session_uid()
$$;

CREATE TABLE public.vendors (
 id uuid PRIMARY KEY
);

CREATE TABLE public.vendor_warehouses (
 id uuid PRIMARY KEY,
 vendor_id uuid NOT NULL REFERENCES public.vendors(id),
 warehouse_name varchar(150) NOT NULL,
 contact_name varchar(150) NOT NULL,
 contact_phone varchar(150) NOT NULL,
 address_line_1 varchar(255) NOT NULL,
 address_line_2 varchar(255),
 city varchar(100) NOT NULL,
 state varchar(100),
 postal_code varchar(20),
 country_code text NOT NULL,
 is_active boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id, vendor_id)
);

ALTER TABLE public.vendor_warehouses
ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.orders (
 id uuid PRIMARY KEY,
 cancelled_at timestamptz,
 fulfilled_at timestamptz
);

CREATE TABLE public.shipments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 warehouse_id uuid NOT NULL REFERENCES public.vendor_warehouses(id),
 order_id uuid NOT NULL REFERENCES public.orders(id),
 status text NOT NULL
);

CREATE TABLE public.order_logistics_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 warehouse_id uuid REFERENCES public.vendor_warehouses(id),
 order_id uuid REFERENCES public.orders(id),
 status text,
 request_kind text
);

CREATE TABLE public.cp_checkout_pricing_revisions (
 id uuid PRIMARY KEY,
 enabled boolean NOT NULL DEFAULT false
);

CREATE TABLE public.cp_checkout_product_terms (
 warehouse_id uuid REFERENCES public.vendor_warehouses(id),
 revision_id uuid REFERENCES public.cp_checkout_pricing_revisions(id),
 product_id uuid
);

CREATE TABLE public.warehouse_courier_mappings (
 warehouse_id uuid REFERENCES public.vendor_warehouses(id),
 is_active boolean,
 registration_status text
);
`;

async function connection() {
  const client = pg.getPgClient();
  await client.connect();
  clients.push(client);

  await client.query(`
    SET statement_timeout = '15s';
    SET lock_timeout = '10s';
  `);

  return client;
}

async function waitBlocked(observer, waiter, blocker) {
  for (let i = 0; i < 50; i++) {
    const result = await observer.query(
      'SELECT $2::int = ANY(pg_blocking_pids($1::int)) AS blocked',
      [waiter, blocker]
    );

    if (result.rows[0].blocked) return;
    await sleep(50);
  }

  throw new Error('Expected transaction blocking was not observed');
}

const settled = promise => promise.then(
  value => ({ value }),
  error => ({ error })
);

try {
  await pg.initialise();
  await pg.start();
  started = true;

  const admin = await connection();
  const writer = await connection();
  const retire = await connection();

  const address = await admin.query(`
    SELECT host(inet_server_addr()) AS host,
           inet_server_port() AS port
  `);

  assert.equal(address.rows[0].host, '127.0.0.1');
  assert.equal(address.rows[0].port, 55439);

  await admin.query(fixture);

  await admin.query(
    await readFile(
      resolve('scripts/warehouse-management/01-warehouse-management.sql'),
      'utf8'
    )
  );

  await admin.query(
    'INSERT INTO public.vendors VALUES($1)', [owner]
  );

  await admin.query(
    'INSERT INTO public.orders(id) VALUES($1)', [oid]
  );

  await retire.query('SET ROLE authenticated');

  await retire.query(
    "SELECT set_config('test.actor', $1, false)",
    [owner]
  );

  async function change(operation, revision, data = {}) {
    const result = await retire.query(
      `SELECT public.cp_warehouse_change_v1(
        $1, $2, $3, $4
      ) AS receipt`,
      [operation, wid, revision, JSON.stringify(data)]
    );

    return result.rows[0].receipt;
  }

  const fields = {
    warehouse_name: 'Race fixture',
    contact_name: 'Synthetic vendor',
    contact_phone: '+923001234567',
    address_line_1: 'Fixture road',
    city: 'Lahore',
    country_code: 'PK'
  };

  assert.equal(
    (await change('register', 0, fields)).revision,
    1
  );

  const assign = () => writer.query(
    `INSERT INTO public.shipments(
      warehouse_id, order_id, status
    ) VALUES($1, $2, 'pending')`,
    [wid, oid]
  );

  const wp = (
    await writer.query('SELECT pg_backend_pid() AS pid')
  ).rows[0].pid;

  const rp = (
    await retire.query('SELECT pg_backend_pid() AS pid')
  ).rows[0].pid;

  // Test 1: Assignment commits before retirement.

  await writer.query('BEGIN');
  await assign();

  await retire.query('BEGIN');

  const pendingRetire = settled(
    change('deactivate', 1)
  );

  await waitBlocked(admin, rp, wp);
  await writer.query('COMMIT');

  assert.equal(
    (await pendingRetire).error?.code,
    '55006'
  );

  await retire.query('ROLLBACK');

  const active = await admin.query(
    'SELECT is_active FROM public.vendor_warehouses WHERE id=$1',
    [wid]
  );

  assert.equal(active.rows[0].is_active, true);

  console.log(
    'PASS: Active shipment blocks warehouse retirement.'
  );

  // Test 2: Preserve history and reject new assignments.

  await admin.query(
    "UPDATE public.shipments SET status='delivered' WHERE warehouse_id=$1",
    [wid]
  );

  await retire.query('BEGIN');

  assert.equal(
    (await change('deactivate', 1)).warehouse.is_active,
    false
  );

  await writer.query('BEGIN');

  const pendingAssign = settled(assign());

  await waitBlocked(admin, wp, rp);
  await retire.query('COMMIT');

  assert.equal(
    (await pendingAssign).error?.code,
    '23514'
  );

  await writer.query('ROLLBACK');

  const history = await admin.query(
    'SELECT count(*)::int AS n FROM public.shipments WHERE warehouse_id=$1',
    [wid]
  );

  assert.equal(history.rows[0].n, 1);

  console.log(
    'PASS: Retired warehouse rejects new assignments.'
  );

  console.log(
    'PASS: Historical shipments preserved.'
  );

  // Test 3: Warehouse reactivation.

  assert.equal(
    (await change('activate', 2)).warehouse.is_active,
    true
  );

  await assign();

  console.log(
    'PASS: Reactivated warehouse accepts assignments.'
  );

  console.log(
    'PASS: Warehouse concurrency fixture completed.'
  );

} catch (error) {
  console.error(
    'FAIL:',
    error.code || '',
    error.message
  );

  process.exitCode = 1;

} finally {
  for (const client of clients) {
    try {
      await client.query('ROLLBACK');
    } catch {}

    try {
      await client.end();
    } catch {}
  }

  if (started) await pg.stop();
}
