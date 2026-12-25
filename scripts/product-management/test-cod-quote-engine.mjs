import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const {PGlite}=await import(
  pathToFileURL(process.argv[2]).href
);

const db=await PGlite.create();

const base='scripts/product-management/';

const revision='f8af947e-879f-4733-9895-6097fb7867cc';

const uid=n=>'10000000-0000-4000-8000-'+
  String(n).padStart(12,'0');

const customer=uid(1);
const other=uid(2);
const nonCustomer=uid(3);
const customerRole=uid(4);

const address=uid(5);
const otherAddress=uid(6);

const vendor1=uid(10);
const vendor2=uid(11);

const warehouse1=uid(20);
const warehouse2=uid(21);

const product1=uid(30);
const product2=uid(31);
const product3=uid(32);

const roles=[
  'anon',
  'authenticated',
  'service_role',
  'authenticator',
  'criticpick_order_executor',
  'criticpick_customer_executor'
];

const evidence=JSON.parse(readFileSync(
  'scripts/evidence/criticpick-production-contracts.json',
  'utf8'
));

function existingFunction(name){
  const results=new Set();

  function visit(value){
    if(typeof value==='string'){
      const source=value.replace(/\r\n/g,'\n').trim();

      if(source.startsWith(
        'CREATE OR REPLACE FUNCTION public.'+name+'('
      )){
        results.add(source);
      }
    }else if(value && typeof value==='object'){
      Object.values(value).forEach(visit);
    }
  }

  visit(evidence);

  assert.equal(
    results.size,
    1,
    'Existing function definition unavailable: '+name
  );

  return [...results][0];
}

const line=(productId,quantity=1)=>({
  productId,
  quantity
});

async function quote(
  lines=[line(product1)],
  actor=customer,
  shippingAddress=address,
  pricingRevision=revision
){
  const {rows}=await db.query(`
    SELECT public.cp_checkout_build_quote_candidate_v1(
      $1,$2,$3,$4::jsonb
    ) AS result
  `,[
    pricingRevision,
    actor,
    shippingAddress,
    JSON.stringify(lines)
  ]);

  return rows[0].result;
}

async function rejected(sql,restore,pattern){
  await db.exec(sql);

  try {
    await assert.rejects(
      quote(),
      pattern
    );
  }finally{
    await db.exec(restore);
  }
}

try {
  // Isolated fixture database only.

  for(const role of roles){
    await db.exec('CREATE ROLE '+role);
  }

  await db.exec(`
    CREATE SCHEMA cp_product_engine;

    CREATE TABLE public.profiles(
      id uuid PRIMARY KEY,
      status text NOT NULL
    );

    CREATE TABLE public.roles(
      id uuid PRIMARY KEY,
      name text NOT NULL
    );

    CREATE TABLE public.user_roles(
      user_id uuid,
      role_id uuid
    );

    CREATE TABLE public.addresses(
      id uuid PRIMARY KEY,
      user_id uuid,
      name text,
      phone text,
      street text,
      city text,
      country_label text
    );

    CREATE TABLE public.currencies(
      code text PRIMARY KEY,
      is_active boolean NOT NULL
    );

    CREATE TABLE public.vendors(
      id uuid PRIMARY KEY,
      is_approved boolean NOT NULL
    );

    CREATE TABLE public.products(
      id uuid PRIMARY KEY,
      vendor_id uuid,
      currency text,
      price numeric,
      is_approved boolean
    );

    CREATE TABLE public.inventory(
      product_id uuid PRIMARY KEY,
      stock integer,
      reserved_quantity integer
    );

    CREATE TABLE public.vendor_warehouses(
      id uuid PRIMARY KEY,
      vendor_id uuid,
      city text,
      country_code text,
      is_active boolean
    );

    CREATE TABLE cp_product_engine.details(
      product_id uuid PRIMARY KEY,
      weight numeric,
      weight_unit text
    );

    CREATE TABLE cp_product_engine.variants(
      product_id uuid
    );

    CREATE TABLE public.cp_checkout_pricing_revisions(
      id uuid PRIMARY KEY,
      currency text NOT NULL CHECK(currency='PKR'),
      enabled boolean NOT NULL CHECK(NOT enabled),
      created_at timestamptz NOT NULL
    );

    CREATE TABLE public.cp_checkout_shipping_rates(
      revision_id uuid NOT NULL REFERENCES
        public.cp_checkout_pricing_revisions(id),

      origin_city text NOT NULL,
      destination_city text NOT NULL,

      max_weight_grams integer NOT NULL
        CHECK(max_weight_grams>0),

      fee_minor bigint NOT NULL
        CHECK(fee_minor>=0),

      PRIMARY KEY(
        revision_id,
        origin_city,
        destination_city,
        max_weight_grams
      )
    );

    CREATE TABLE public.cp_checkout_product_terms(
      revision_id uuid NOT NULL REFERENCES
        public.cp_checkout_pricing_revisions(id),

      product_id uuid NOT NULL,
      vendor_id uuid NOT NULL,
      warehouse_id uuid NOT NULL,

      unit_weight_grams integer NOT NULL
        CHECK(unit_weight_grams>0),

      tax_treatment text NOT NULL
        CHECK(tax_treatment IN ('inclusive','exclusive')),

      tax_rate_bps integer NOT NULL
        CHECK(tax_rate_bps BETWEEN 0 AND 10000),

      PRIMARY KEY(revision_id,product_id)
    );

    -- Simplified publication dependency for isolation.
    CREATE FUNCTION public.cp_public_product_visible(p_id uuid)
    RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
      SELECT EXISTS(
        SELECT 1
        FROM public.products p
        JOIN public.vendors v ON v.id=p.vendor_id
        WHERE p.id=p_id
          AND p.is_approved IS TRUE
          AND v.is_approved IS TRUE
      )
    $$;

    INSERT INTO public.profiles VALUES
      ('${customer}','active'),
      ('${other}','active'),
      ('${nonCustomer}','active');

    INSERT INTO public.roles VALUES
      ('${customerRole}','customer');

    INSERT INTO public.user_roles VALUES
      ('${customer}','${customerRole}'),
      ('${other}','${customerRole}');

    INSERT INTO public.addresses VALUES
      (
        '${address}','${customer}',
        'Test Customer','03000000000',
        'Test Street','Lahore','Pakistan'
      ),
      (
        '${otherAddress}','${other}',
        'Other Customer','03000000000',
        'Test Street','Lahore','Pakistan'
      );

    INSERT INTO public.currencies VALUES
      ('PKR',true);

    INSERT INTO public.vendors VALUES
      ('${vendor1}',true),
      ('${vendor2}',true);

    INSERT INTO public.vendor_warehouses VALUES
      ('${warehouse1}','${vendor1}','Mianwali','PK',true),
      ('${warehouse2}','${vendor2}','Karachi','PK',true);

    INSERT INTO public.products VALUES
      ('${product1}','${vendor1}','PKR',3500,true),
      ('${product2}','${vendor1}','PKR',1000,true),
      ('${product3}','${vendor2}','PKR',1500,true);

    INSERT INTO public.inventory VALUES
      ('${product1}',100,2),
      ('${product2}',100,2),
      ('${product3}',100,2);

    INSERT INTO cp_product_engine.details VALUES
      ('${product1}',1,'kg'),
      ('${product2}',500,'g'),
      ('${product3}',1,'kg');
  `);

  await db.exec(readFileSync(
    base+'20-cod-shipping-policy.sql','utf8'
  ));

  for(const name of [
    'cp_checkout_tax_candidate',
    'cp_checkout_shipping_fee_candidate',
    'cp_checkout_quote_totals_candidate'
  ]){
    await db.exec(existingFunction(name));
  }

  const forward=readFileSync(
    base+'21-cod-quote-engine.sql','utf8'
  );

  const rollback=readFileSync(
    base+'rollback/21-cod-quote-engine.rollback.sql',
    'utf8'
  );

  await db.exec(forward);

  console.log('PASS: Migration 21 installed');

  // Test-only routes and tax rates.
  // These are not live business tax configurations.

  await db.exec(`
    SELECT public.cp_checkout_prepare_shipping_route_v1(
      '${revision}','mianwali','lahore',5000
    );

    SELECT public.cp_checkout_prepare_shipping_route_v1(
      '${revision}','karachi','lahore',5000
    );

    INSERT INTO public.cp_checkout_product_terms VALUES
      (
        '${revision}','${product1}','${vendor1}',
        '${warehouse1}',1000,'inclusive',1000
      ),
      (
        '${revision}','${product2}','${vendor1}',
        '${warehouse1}',500,'inclusive',0
      ),
      (
        '${revision}','${product3}','${vendor2}',
        '${warehouse2}',1000,'exclusive',1000
      );
  `);

  const first=await quote();

  assert.equal(first.preview_only,true);
  assert.equal(first.customer_id,customer);
  assert.equal(first.address_id,address);
  assert.equal(first.currency,'PKR');
  assert.equal(first.payment_method,'cod');

  assert.equal(first.subtotal_minor,350000);
  assert.equal(first.shipping_minor,25000);
  assert.equal(first.included_tax_minor,31818);
  assert.equal(first.added_tax_minor,0);
  assert.equal(first.total_minor,375000);
  assert.equal(first.shipment_groups,1);
  assert.equal(first.lines[0].unit_price_minor,350000);

  console.log('PASS: Trusted 1kg product quotation');

  const combined=await quote([
    line(product1),
    line(product2)
  ]);

  assert.equal(combined.subtotal_minor,450000);
  assert.equal(combined.shipping_minor,40000);
  assert.equal(combined.total_minor,490000);
  assert.equal(combined.shipment_groups,1);

  console.log('PASS: Same-warehouse weight aggregation');

  const multiple=await quote([
    line(product1),
    line(product3)
  ]);

  assert.equal(multiple.subtotal_minor,500000);
  assert.equal(multiple.shipping_minor,50000);
  assert.equal(multiple.added_tax_minor,15000);
  assert.equal(multiple.total_minor,565000);
  assert.equal(multiple.shipment_groups,2);

  console.log('PASS: Multi-vendor shipping and tax separation');

  await assert.rejects(
    quote([line(product1)],other,address),
    /Authorized Pakistan address required/
  );

  await assert.rejects(
    quote([line(product1)],nonCustomer,address),
    /Active customer required/
  );

  await assert.rejects(
    quote([line(product1)],customer,otherAddress),
    /Authorized Pakistan address required/
  );

  console.log('PASS: Customer and address ownership');

  for(const input of [
    null,
    {},
    [],
    [line(product1,0)],
    [line(product1,100)],
    [line(product1,1.5)],
    [line(product1,'1')],
    [line(product1),line(product1)],
    [{...line(product1),price:1}],
    [{...line(product1),shippingFee:0}]
  ]){
    await assert.rejects(quote(input));
  }

  console.log('PASS: Invalid and manipulated cart inputs');

  await db.exec(`
    UPDATE public.products
    SET price=3600 WHERE id='${product1}'
  `);

  assert.equal(
    (await quote()).total_minor,
    385000
  );

  await db.exec(`
    UPDATE public.products
    SET price=3500 WHERE id='${product1}'
  `);

  console.log('PASS: Current database price enforced');

  const unavailable=
    /Product, stock or pricing configuration unavailable/;

  await rejected(
    `UPDATE public.products SET is_approved=false
     WHERE id='${product1}'`,
    `UPDATE public.products SET is_approved=true
     WHERE id='${product1}'`,
    unavailable
  );

  await rejected(
    `UPDATE public.vendors SET is_approved=false
     WHERE id='${vendor1}'`,
    `UPDATE public.vendors SET is_approved=true
     WHERE id='${vendor1}'`,
    unavailable
  );

  await rejected(
    `UPDATE public.inventory SET reserved_quantity=100
     WHERE product_id='${product1}'`,
    `UPDATE public.inventory SET reserved_quantity=2
     WHERE product_id='${product1}'`,
    unavailable
  );

  await rejected(
    `UPDATE public.vendor_warehouses SET is_active=false
     WHERE id='${warehouse1}'`,
    `UPDATE public.vendor_warehouses SET is_active=true
     WHERE id='${warehouse1}'`,
    unavailable
  );

  await rejected(
    `UPDATE cp_product_engine.details SET weight=2
     WHERE product_id='${product1}'`,
    `UPDATE cp_product_engine.details SET weight=1
     WHERE product_id='${product1}'`,
    unavailable
  );

  await rejected(
    `INSERT INTO cp_product_engine.variants
     VALUES('${product1}')`,
    `DELETE FROM cp_product_engine.variants
     WHERE product_id='${product1}'`,
    unavailable
  );

  console.log('PASS: Publication, stock, warehouse and weight guards');

  await rejected(
    `UPDATE public.addresses SET city='unconfigured'
     WHERE id='${address}'`,
    `UPDATE public.addresses SET city='Lahore'
     WHERE id='${address}'`,
    /Shipping rate unavailable/
  );

  await assert.rejects(
    quote([line(product1,6)]),
    /Shipping rate unavailable/
  );

  console.log('PASS: Unsupported destination and shipment weight blocked');

  for(const role of roles){
    const {rows:[permissions]}=await db.query(`
      SELECT has_function_privilege(
        $1,
        'public.cp_checkout_build_quote_candidate_v1(uuid,uuid,uuid,jsonb)',
        'EXECUTE'
      ) AS allowed
    `,[role]);

    assert.equal(permissions.allowed,false);

    await db.exec('SET ROLE '+role);

    try {
      await assert.rejects(
        quote(),
        /permission denied/
      );
    }finally{
      await db.exec('RESET ROLE');
    }
  }

  console.log('PASS: Private calculation access protected');

  const {rows:[inventory]}=await db.query(`
    SELECT stock,reserved_quantity
    FROM public.inventory
    WHERE product_id=$1
  `,[product1]);

  assert.equal(inventory.stock,100);
  assert.equal(inventory.reserved_quantity,2);

  const {rows:[release]}=await db.query(`
    SELECT enabled
    FROM public.cp_checkout_pricing_revisions
    WHERE id=$1
  `,[revision]);

  assert.equal(release.enabled,false);

  console.log('PASS: Preview does not reserve stock or enable checkout');

  await db.exec(rollback);
  await db.exec(forward);

  assert.equal(
    (await quote()).total_minor,
    375000
  );

  console.log('PASS: Rollback and reapplication');

  console.log('ALL COD QUOTE ENGINE TESTS PASSED');

}finally{
  await db.close();
}
