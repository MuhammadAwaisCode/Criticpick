import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const {PGlite} = await import(
  pathToFileURL(process.argv[2]).href
);

const db = await PGlite.create();

const base = 'scripts/product-management/';
const revision = 'f8af947e-879f-4733-9895-6097fb7867cc';

const migration = readFileSync(
  base+'20-cod-shipping-policy.sql',
  'utf8'
);

const rollback = readFileSync(
  base+'rollback/20-cod-shipping-policy.rollback.sql',
  'utf8'
);

const roles = [
  'anon',
  'authenticated',
  'service_role',
  'authenticator',
  'criticpick_order_executor'
];

async function prepare(
  origin,
  destination,
  grams,
  id=revision
){
  const {rows} = await db.query(
    `SELECT
       public.cp_checkout_prepare_shipping_route_v1(
         $1,$2,$3,$4
       ) AS count`,
    [id,origin,destination,grams]
  );

  return Number(rows[0].count);
}

async function fee(
  grams,
  destination='lahore',
  origin='mianwali'
){
  const {rows} = await db.query(
    `SELECT fee_minor
     FROM public.cp_checkout_shipping_rates
     WHERE revision_id=$1
       AND origin_city=$2
       AND destination_city=$3
       AND max_weight_grams >= $4
     ORDER BY max_weight_grams
     LIMIT 1`,
    [revision,origin,destination,grams]
  );

  return rows.length
    ? Number(rows[0].fee_minor)
    : null;
}

async function countRates(){
  const {rows} = await db.query(
    'SELECT count(*) AS count '+
    'FROM public.cp_checkout_shipping_rates'
  );

  return Number(rows[0].count);
}

try {
  // Isolated database fixtures only.

  for(const role of roles){
    await db.exec('CREATE ROLE '+role);
  }

  await db.exec(`
    CREATE TABLE public.cp_checkout_pricing_revisions (
      id uuid PRIMARY KEY,
      currency text NOT NULL CHECK(currency='PKR'),
      enabled boolean NOT NULL CHECK(NOT enabled),
      created_at timestamptz NOT NULL
    );

    CREATE TABLE public.cp_checkout_shipping_rates (
      revision_id uuid NOT NULL REFERENCES
        public.cp_checkout_pricing_revisions(id)
        ON DELETE RESTRICT,

      origin_city text NOT NULL
        CHECK(origin_city=lower(btrim(origin_city))),

      destination_city text NOT NULL
        CHECK(destination_city=lower(btrim(destination_city))),

      max_weight_grams integer NOT NULL
        CHECK(max_weight_grams>0),

      fee_minor bigint NOT NULL CHECK(
        fee_minor BETWEEN 0 AND 9007199254740991
      ),

      PRIMARY KEY (
        revision_id,
        origin_city,
        destination_city,
        max_weight_grams
      )
    );

    CREATE TABLE public.cp_checkout_product_terms (
      revision_id uuid NOT NULL REFERENCES
        public.cp_checkout_pricing_revisions(id)
        ON DELETE RESTRICT,

      product_id uuid NOT NULL,

      PRIMARY KEY(revision_id,product_id)
    );
  `);

  await db.exec(migration);

  console.log('PASS: Migration 20 installed');

  const {rows:[policy]} = await db.query(`
    SELECT p.*,r.enabled,r.currency
    FROM public.cp_checkout_shipping_policies p
    JOIN public.cp_checkout_pricing_revisions r
      ON r.id=p.revision_id
    WHERE r.id=$1
  `,[revision]);

  assert.equal(policy.enabled,false);
  assert.equal(policy.currency,'PKR');
  assert.equal(Number(policy.base_weight_grams),1000);
  assert.equal(Number(policy.base_fee_minor),25000);
  assert.equal(Number(policy.additional_weight_grams),1000);
  assert.equal(Number(policy.additional_fee_minor),15000);

  assert.equal(await countRates(),0);

  console.log('PASS: Approved policy; no fake routes');

  await assert.rejects(
    db.query(`
      UPDATE public.cp_checkout_pricing_revisions
      SET enabled=true WHERE id=$1
    `,[revision])
  );

  console.log('PASS: Production release guard preserved');

  // Synthetic route, never inserted into production.
  assert.equal(
    await prepare(' Mianwali ',' Lahore ',4500),
    5
  );

  for(const [weight,expected] of [
    [1,25000],
    [500,25000],
    [999,25000],
    [1000,25000],
    [1001,40000],
    [1500,40000],
    [2000,40000],
    [2001,55000],
    [2500,55000],
    [3000,55000],
    [3500,70000],
    [4000,70000],
    [4001,85000],
    [4500,85000]
  ]){
    assert.equal(
      await fee(weight),
      expected,
      'Weight: '+weight
    );
  }

  console.log('PASS: All shipping price boundaries');

  assert.equal(await fee(4501),null);
  assert.equal(await fee(1000,'unconfigured'),null);

  console.log('PASS: Unsupported route and weight blocked');

  assert.equal(
    await prepare('mianwali','rawalpindi',500),
    1
  );

  assert.equal(await fee(500,'rawalpindi'),25000);
  assert.equal(await fee(501,'rawalpindi'),null);

  console.log('PASS: Partial maximum-weight boundary');

  const before=await countRates();

  await assert.rejects(
    prepare('mianwali','lahore',9000),
    /already configured/
  );

  for(const weight of [0,-1,2147483647]){
    await assert.rejects(
      prepare('mianwali','islamabad',weight)
    );
  }

  await assert.rejects(
    prepare('','lahore',1000)
  );

  await assert.rejects(
    prepare('mianwali','lahore\n',1000)
  );

  await assert.rejects(
    prepare(
      'mianwali',
      'islamabad',
      1000,
      '10000000-0000-4000-8000-000000000001'
    )
  );

  assert.equal(await countRates(),before);

  console.log('PASS: Invalid inputs and overwrite protection');

  const {rows:[security]}=await db.query(`
    SELECT relrowsecurity AS enabled
    FROM pg_class
    WHERE oid=
      'public.cp_checkout_shipping_policies'::regclass
  `);

  assert.equal(security.enabled,true);

  for(const role of roles){
    const {rows:[grants]}=await db.query(`
      SELECT
        has_table_privilege(
          $1,
          'public.cp_checkout_shipping_policies',
          'SELECT'
        ) AS can_read,
        has_function_privilege(
          $1,
          'public.cp_checkout_prepare_shipping_route_v1(uuid,text,text,integer)',
          'EXECUTE'
        ) AS can_execute
    `,[role]);

    assert.equal(grants.can_read,false);
    assert.equal(grants.can_execute,false);

    await db.exec('SET ROLE '+role);

    try {
      await assert.rejects(
        prepare('mianwali','islamabad',1000),
        /permission denied/
      );
    } finally {
      await db.exec('RESET ROLE');
    }
  }

  console.log('PASS: RLS and restricted configuration access');

  await assert.rejects(
    db.exec(rollback),
    /rollback blocked/
  );

  await db.exec('ROLLBACK;');

  console.log('PASS: Configured-state rollback blocked');

  // Cleanup is strictly inside the isolated test database.
  await db.exec(
    'DELETE FROM public.cp_checkout_shipping_rates'
  );

  await db.exec(rollback);
  await db.exec(migration);

  assert.equal(await countRates(),0);

  console.log('PASS: Empty-state rollback and reapplication');

  console.log('ALL COD SHIPPING POLICY TESTS PASSED');

} finally {
  await db.close();
}
