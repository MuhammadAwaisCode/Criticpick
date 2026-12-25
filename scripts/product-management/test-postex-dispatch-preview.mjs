import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {
  previewDispatchGroups
} from '../../src/lib/postex-dispatch-preview.mjs';

const {PGlite}=await import(pathToFileURL(process.argv[2]).href);
const db=await PGlite.create();

const base='scripts/product-management/';
const migration=readFileSync(
  base+'24-postex-dispatch-preview.sql','utf8'
);
const rollback=readFileSync(
  base+'rollback/24-postex-dispatch-preview.rollback.sql','utf8'
);

const uid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');

const admin=uid(1);
const customer=uid(2);
const vendor=uid(3);
const warehouse=uid(4);
const order=uid(5);
const item=uid(6);
const request=uid(7);
const vendor2=uid(8);
const warehouse2=uid(9);
const item2=uid(10);
const request2=uid(11);

async function asRole(role,fn){
  await db.exec('SET ROLE '+role);
  try{return await fn();}
  finally{await db.exec('RESET ROLE');}
}

async function snapshot(){
  return asRole('authenticated',async()=>{
    const {rows}=await db.query(
      'SELECT public.cp_admin_postex_dispatch_preview($1) AS result',
      [request]
    );
    return rows[0].result;
  });
}

async function preview(){
  return previewDispatchGroups(await snapshot(),request);
}

async function claims(actor=admin,aal='aal2',kind='superadmin'){
  await db.query(
    `SELECT
      set_config('fixture.actor',$1,false),
      set_config('fixture.aal',$2,false),
      set_config('fixture.kind',$3,false)`,
    [actor,aal,kind]
  );
}

try{
  for(const role of [
    'anon','authenticated','service_role','authenticator',
    'criticpick_order_executor','criticpick_customer_executor'
  ]){
    await db.exec('CREATE ROLE '+role);
  }

  await db.exec(`
    CREATE TABLE public.orders(
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL,
      currency text,
      payment_method text,
      payment_status text,
      status text,
      checkout_request_id uuid,
      cancelled_at timestamptz,
      fulfilled_at timestamptz,
      subtotal numeric(18,2),
      shipping_fee numeric(18,2),
      tax_amount numeric(18,2),
      discount_amount numeric(18,2),
      total_amount numeric(18,2)
    );

    CREATE TABLE public.order_items(
      id uuid PRIMARY KEY,
      order_id uuid,
      vendor_id uuid,
      quantity integer,
      currency text,
      total_price numeric(18,2),
      inventory_state text,
      allocated_quantity integer,
      status text
    );

    CREATE TABLE public.order_logistics_requests(
      id uuid PRIMARY KEY,
      order_item_id uuid,
      order_id uuid,
      vendor_id uuid,
      warehouse_id uuid,
      case_id uuid,
      request_kind text,
      status text,
      quantity integer
    );

    CREATE TABLE public.vendor_warehouses(
      id uuid PRIMARY KEY,
      vendor_id uuid,
      is_active boolean,
      country_code text
    );

    CREATE TABLE public.vendors(
      id uuid PRIMARY KEY,
      user_id uuid,
      is_approved boolean,
      account_status text
    );

    CREATE TABLE public.postex_pickup_policy(
      singleton boolean PRIMARY KEY,
      draft_mode text,
      booking_enabled boolean
    );

    CREATE TABLE public.postex_booking_attempts(
      request_id uuid PRIMARY KEY,
      payload_body text
    );

    CREATE TABLE public.shipments(order_id uuid);
    CREATE TABLE public.shipment_items(order_id uuid);

    CREATE TABLE public.fixture_mapping(
      warehouse_id uuid PRIMARY KEY,
      ready boolean
    );

    CREATE FUNCTION public.cp_order_portal_actor(p_mode text)
    RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog','pg_temp'
    AS $fn$
    BEGIN
      IF p_mode <> 'admin'
         OR current_setting('fixture.aal',true)
            IS DISTINCT FROM 'aal2'
         OR current_setting('fixture.kind',true)
            IS DISTINCT FROM 'superadmin'
      THEN
        RAISE EXCEPTION 'Superadmin MFA required'
          USING ERRCODE='42501';
      END IF;

      RETURN current_setting('fixture.actor')::uuid;
    END;
    $fn$;

    REVOKE ALL ON FUNCTION
      public.cp_order_portal_actor(text) FROM PUBLIC;

    GRANT EXECUTE ON FUNCTION
      public.cp_order_portal_actor(text)
      TO criticpick_order_executor;

    CREATE FUNCTION public.cp_logistics_mapping_ready(p_id uuid)
    RETURNS boolean LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog','pg_temp'
    AS $fn$
      SELECT EXISTS(
        SELECT 1 FROM public.fixture_mapping
        WHERE warehouse_id=p_id AND ready
      )
    $fn$;
  `);

  const readable=[
    'orders','order_items','order_logistics_requests',
    'vendors','postex_pickup_policy','shipments',
    'shipment_items','fixture_mapping'
  ];

  for(const table of [
    ...readable,'vendor_warehouses','postex_booking_attempts'
  ]){
    await db.exec(`
      ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;

      CREATE POLICY fixture_read
      ON public.${table}
      FOR SELECT TO criticpick_order_executor
      USING(true);
    `);
  }

  for(const table of readable){
    await db.exec(`
      GRANT SELECT ON public.${table}
      TO criticpick_order_executor;
    `);
  }

  await db.exec(`
    GRANT SELECT(id,vendor_id,is_active,country_code)
    ON public.vendor_warehouses
    TO criticpick_order_executor;

    GRANT SELECT(request_id)
    ON public.postex_booking_attempts
    TO criticpick_order_executor;

    INSERT INTO public.orders VALUES(
      '${order}','${customer}','PKR','cod','unpaid','pending',
      '${uid(99)}',NULL,NULL,3500,250,0,0,3750
    );

    INSERT INTO public.vendors VALUES
      ('${vendor}','${vendor}',true,'active'),
      ('${vendor2}','${vendor2}',true,'active');

    INSERT INTO public.vendor_warehouses VALUES
      ('${warehouse}','${vendor}',true,'PK'),
      ('${warehouse2}','${vendor2}',true,'PK');

    INSERT INTO public.fixture_mapping VALUES
      ('${warehouse}',true),
      ('${warehouse2}',true);

    INSERT INTO public.order_items VALUES(
      '${item}','${order}','${vendor}',
      1,'PKR',3500,'reserved',0,'pending'
    );

    INSERT INTO public.order_logistics_requests VALUES(
      '${request}','${item}','${order}',
      '${vendor}','${warehouse}',NULL,
      'dispatch','requested',1
    );

    INSERT INTO public.postex_pickup_policy
    VALUES(true,'vendor',false);
  `);

  await db.exec(
    'REVOKE CREATE ON SCHEMA public FROM PUBLIC'
  );

  const canCreate = async () => {
    const {rows}=await db.query(
      "SELECT has_schema_privilege('criticpick_order_executor','public','CREATE') AS allowed"
    );
    return rows[0].allowed;
  };

  assert.equal(await canCreate(),false);

  await db.exec(migration);

  assert.equal(await canCreate(),false);

  console.log('PASS: Schema CREATE permission not retained');
  console.log('PASS: Migration installed with restricted grants');

  await claims();

  let result=await preview();

  assert.equal(result.state,'preview');
  assert.equal(result.groups.length,1);
  assert.equal(result.total,'3750.00');
  assert.equal(result.groups[0].codCandidate,'3750.00');
  assert.equal(result.bookingAllowed,false);

  console.log('PASS: Correct single-vendor COD preview');

  for(const role of ['anon','service_role']){
    await assert.rejects(
      asRole(role,()=>db.query(
        'SELECT public.cp_admin_postex_dispatch_preview($1)',
        [request]
      )),
      /permission denied/
    );
  }

  await claims(admin,'aal1');
  await assert.rejects(snapshot,/MFA required/);

  await claims(admin,'aal2','customer');
  await assert.rejects(snapshot,/MFA required/);

  await claims(vendor);
  await assert.rejects(snapshot,/Dispatch request unavailable/);

  await claims(customer);
  await assert.rejects(snapshot,/Dispatch request unavailable/);

  await claims();

  console.log('PASS: Access, MFA and actor-conflict checks');

  await db.exec(`
    UPDATE public.fixture_mapping SET ready=false
    WHERE warehouse_id='${warehouse}';
  `);

  assert.equal((await preview()).state,'blocked');

  await db.exec(`
    UPDATE public.fixture_mapping SET ready=true;

    UPDATE public.order_logistics_requests SET quantity=2
    WHERE id='${request}';
  `);

  assert.equal((await preview()).state,'blocked');

  await db.exec(`
    UPDATE public.order_logistics_requests SET quantity=1;

    UPDATE public.order_items
    SET inventory_state='released';
  `);

  assert.equal((await preview()).state,'blocked');

  await db.exec(`
    UPDATE public.order_items
    SET inventory_state='reserved';

    UPDATE public.orders SET total_amount=4000;
  `);

  assert.equal((await preview()).state,'blocked');

  await db.exec(`
    UPDATE public.orders SET total_amount=3750;
  `);

  console.log('PASS: Mapping, quantity, inventory and total checks');

  await db.exec(`
    INSERT INTO public.postex_booking_attempts
    VALUES('${request}','fixture only');
  `);

  assert.equal((await preview()).state,'blocked');

  await db.exec(`
    DELETE FROM public.postex_booking_attempts;

    INSERT INTO public.shipments VALUES('${order}');
  `);

  assert.equal((await preview()).state,'blocked');

  await db.exec(`
    DELETE FROM public.shipments;

    UPDATE public.postex_pickup_policy
    SET booking_enabled=true;
  `);

  assert.equal((await preview()).state,'blocked');

  await db.exec(`
    UPDATE public.postex_pickup_policy
    SET booking_enabled=false;
  `);

  console.log('PASS: Existing booking and shipment protections');

  await db.exec(`
    INSERT INTO public.order_items VALUES(
      '${item2}','${order}','${vendor2}',
      1,'PKR',1000,'reserved',0,'pending'
    );

    UPDATE public.orders
    SET subtotal=4500,total_amount=4750;
  `);

  assert.equal((await preview()).state,'blocked');

  await db.exec(`
    INSERT INTO public.order_logistics_requests VALUES(
      '${request2}','${item2}','${order}',
      '${vendor2}','${warehouse2}',NULL,
      'dispatch','requested',1
    );
  `);

  result=await preview();

  assert.equal(result.state,'preview');
  assert.equal(result.groups.length,2);
  assert.equal(result.allocationStatus,'allocation_required');
  assert(result.groups.every(g=>g.codCandidate===null));
  assert.equal(result.bookingAllowed,false);

  console.log('PASS: Multi-vendor grouping and safe COD allocation');

  await db.exec(rollback);
  await db.exec(migration);

  assert.equal((await preview()).state,'preview');

  console.log('PASS: Rollback and reapplication');
  console.log('ALL POSTEX DISPATCH PREVIEW TESTS PASSED');

}finally{
  await db.close();
}
