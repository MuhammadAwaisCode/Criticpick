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

  await db.exec(`
   CREATE SCHEMA auth;
   CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.uid')::uuid $$;
   CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"role":"authenticated"}'::jsonb $$;
   CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz);
   INSERT INTO auth.users VALUES ('${customer}',now()),('${other}',now());
   ALTER TABLE public.addresses ADD COLUMN state text, ADD COLUMN postal text;
   ALTER TABLE public.products ADD COLUMN title text DEFAULT 'Fixture';
   ALTER TABLE public.inventory ADD COLUMN updated_at timestamptz;
   CREATE TABLE public.courier_providers(id int,provider_code text,country_code text,is_active boolean,supports_cod boolean);
   INSERT INTO public.courier_providers VALUES(1,'POSTEX','PK',true,true);
   CREATE TABLE public.warehouse_courier_mappings(warehouse_id uuid,courier_provider_id int,is_active boolean,registration_status text,registered_at timestamptz,pickup_address_code text);
   CREATE TABLE public.coupons(id uuid, code text,is_active boolean,is_public boolean,currency text,starts_at timestamptz,expires_at timestamptz,usage_limit int,usage int,vendor_id uuid,minimum_order_amount numeric,discount_type text,discount_value numeric);
   INSERT INTO public.coupons VALUES('${uid(101)}','TEST',true,true,'PKR',now(),null,1,0,'${vendor1}',0,'fixed',100);
   CREATE TABLE public.orders(id uuid PRIMARY KEY,user_id uuid,customer_id text,order_number text,status text,payment_status text,payment_method text,currency text,subtotal numeric,shipping_fee numeric,tax_amount numeric,discount_amount numeric,amount numeric,total numeric,total_amount numeric,shipping_address jsonb,coupon_id uuid,checkout_request_id uuid,checkout_request jsonb,placed_at timestamptz,UNIQUE(user_id,checkout_request_id),CHECK(total=subtotal+shipping_fee+tax_amount-discount_amount));
   CREATE TABLE public.order_items(order_id uuid,product_id uuid,vendor_id uuid,product_name text,quantity int,price numeric,currency text,status text,inventory_state text,allocated_quantity int,total_price numeric GENERATED ALWAYS AS (price*quantity) STORED);
   SET test.uid='${customer}';
  `);
  const sql=name=>readFileSync(base+name+'.sql','utf8');
  const install=()=>db.exec(sql('22-cod'));
  const release=()=>db.exec(sql('23-release.manual'));
  const undo=()=>db.exec(sql('rollback/22-cod.rollback'));
  await install(); await undo(); await install();
  const get=async(query,args=[])=>(await db.query(query,args)).rows[0].r;
  const ask=(id,items=[line(product1)],code=null)=>get('SELECT public.cp_customer_checkout_quote_v1($1,$2,$3,$4) r',[uid(id),address,JSON.stringify(items),code]);
  const place=(q,amount=q.total_minor)=>get('SELECT public.cp_customer_checkout_place_v1($1,$2,$3,$4) r',[q.quote_id,q.request_id,amount,null]);
  await assert.rejects(ask(200),/no rows/);
  await assert.rejects(release(),/No configured/); await db.exec('ROLLBACK');
  await db.exec("INSERT INTO public.warehouse_courier_mappings SELECT id,1,true,'registered',now(),'fixture' FROM public.vendor_warehouses");
  await release();
  await db.exec('SET ROLE anon'); await assert.rejects(ask(200),/permission denied/);
  await db.exec('RESET ROLE; SET ROLE authenticated');
  await assert.rejects(db.query('SELECT * FROM cp_cod.quotes'),/permission denied/);
  await assert.rejects(ask(200,[{...line(product1),price:1}]),/Invalid cart/);
  const q=await ask(201,[line(product1),line(product3)]);
  assert.equal(q.total_minor,565000);
  assert.equal(q.added_tax_minor,15000);
  assert.equal(q.shipping_minor,50000);
  assert.equal(q.address,undefined);
  assert.deepEqual(await ask(201,[line(product1),line(product3)]),q);
  await assert.rejects(ask(201),/New request/);
  await assert.rejects(place(q,1),/Invalid confirmation/);
  await db.exec("SET test.uid='"+other+"'");
  await assert.rejects(place(q),/no rows/);
  await db.exec("SET test.uid='"+customer+"'");
  const order=await place(q);
  assert.equal(order.status,'placed'); assert.deepEqual(await place(q),order);
  await db.exec('RESET ROLE');
  assert.equal(Number(await get('SELECT count(*) r FROM public.orders')),1);
  assert.equal(Number(await get('SELECT sum(reserved_quantity) r FROM public.inventory')),8);
  console.log('PASS: guards, isolation, multi-vendor tax, order and replay');
  const stale=await ask(202);
  await db.exec("UPDATE public.products SET price=3550 WHERE id='"+product1+"'");
  assert.equal((await place(stale)).status,'not_placed');
  await db.exec("UPDATE public.products SET price=3500 WHERE id='"+product1+"'");
  assert.equal((await place(stale)).status,'not_placed');
  const exp=await ask(203);
  await db.exec("UPDATE cp_cod.quotes SET expires=now() WHERE id='"+exp.quote_id+"'");
  assert.equal((await place(exp)).terminal,true);
  const discounted=await ask(204,[line(product1)],'TEST');
  assert.equal(discounted.total_minor,365000);
  assert.equal((await place(discounted)).status,'placed');
  await assert.rejects(ask(205,[line(product1)],'TEST'),/no rows/);
  const race=await ask(206);
  await db.exec("UPDATE public.inventory SET stock=reserved_quantity WHERE product_id='"+product1+"'");
  assert.equal((await place(race)).status,'not_placed');
  assert.equal(Number(await get('SELECT count(*) r FROM public.orders')),2);
  await assert.rejects(undo(),/history exists/); await db.exec('ROLLBACK');
  await db.exec(sql('rollback/23-release.rollback'));
  await assert.rejects(ask(207,[line(product2)]),/no rows/);
  console.log('PASS: stale price, expiry, coupon, stock, rollback and release controls');
} finally {await db.close()}
