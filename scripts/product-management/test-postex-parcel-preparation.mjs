import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {
  parseParcelForm,parseCarrierDraftForm,validParcelContext,savedParcel,savedCarrierDraft
} from '../../src/lib/postex-parcel-preparation.mjs';
import {verifiedShipment} from '../../src/lib/postex-shipment-read.mjs';

if (!process.argv[2]) throw Error('Supply the local PGlite module path');
const {PGlite}=await import(pathToFileURL(process.argv[2]).href);
const db=await PGlite.create();
const base='scripts/product-management/';
const migration=readFileSync(base+'25-postex-parcel-preparation.sql','utf8');
const rollback=readFileSync(base+'rollback/25-postex-parcel-preparation.rollback.sql','utf8');
const uid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [admin,customer,vendor,warehouse,order,item,request,provider,shipment]=
  Array.from({length:9},(_,i)=>uid(i+1));
const reference='CP-'+request.replaceAll('-','');
const track='SYNTHETIC-TRACK-25';
const roles=['anon','authenticated','service_role','authenticator','criticpick_order_executor','criticpick_customer_executor'];

const form=values=>{const f=new FormData(); for(const [k,v] of Object.entries(values))f.set(k,String(v)); return f;};
const parcelForm=form({request,revision:0,weightGrams:1150,pieces:1});
assert.deepEqual(parseParcelForm(parcelForm),{p_request:request,p_expected_revision:0,p_weight_grams:1150,p_pieces:1});
for(const bad of ['0','-1','1.5','1e3',' 1000','2147483648','']){
  assert.equal(parseParcelForm(form({request,revision:0,weightGrams:bad,pieces:1})),null);
}
parcelForm.append('weightGrams','1200');
assert.equal(parseParcelForm(parcelForm),null);
assert.equal(parseCarrierDraftForm(form({request,policyRevision:1,weightUnit:'kg',invoiceDivision:2})),null);
assert(parseCarrierDraftForm(form({request,policyRevision:1,weightUnit:'kg',invoiceDivision:0})));
console.log('PASS: Strict server-action measurement and configuration parsing');

async function asRole(role,fn){
  await db.exec('SET ROLE '+role);
  try{return await fn();}finally{await db.exec('RESET ROLE');}
}
async function rpc(fn,args,role='authenticated'){
  return asRole(role,async()=>{
    const placeholders=args.map((_,i)=>'$'+(i+1)).join(',');
    const {rows}=await db.query('SELECT public.'+fn+'('+placeholders+') AS result',args);
    return rows[0].result;
  });
}
const ctx=(id=request)=>rpc('cp_admin_postex_parcel_context',[id]);
const measure=(rev,grams,count,id=request)=>rpc('cp_admin_save_postex_parcel',[id,rev,grams,count]);
const config=(rev,unit,div)=>rpc('cp_admin_save_postex_carrier_draft',[rev,unit,div]);
const readShipment=()=>rpc('cp_admin_postex_verified_shipment',[request]);
const claims=async(actor=admin,aal='aal2',kind='superadmin')=>{
  await db.query("SELECT set_config('fixture.actor',$1,false),set_config('fixture.aal',$2,false),set_config('fixture.kind',$3,false)",[actor,aal,kind]);
};
const noCreate=async()=>{
  const {rows}=await db.query("SELECT has_schema_privilege('criticpick_order_executor','public','CREATE') AS v");
  assert.equal(rows[0].v,false);
};
try {
  for(const role of roles) await db.exec('CREATE ROLE '+role);
  await db.exec(`
    REVOKE CREATE ON SCHEMA public FROM PUBLIC;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    INSERT INTO auth.users VALUES('${admin}'),('${customer}'),('${vendor}');

    CREATE TABLE public.orders(id uuid PRIMARY KEY,user_id uuid NOT NULL,
      currency text NOT NULL,total_amount numeric(18,2) NOT NULL);
    CREATE TABLE public.order_logistics_requests(id uuid PRIMARY KEY,order_id uuid,
      vendor_id uuid,warehouse_id uuid,order_item_id uuid,quantity integer,status text);
    CREATE TABLE public.postex_booking_plans(request_id uuid PRIMARY KEY,order_id uuid,internal_reference text);
    CREATE TABLE public.postex_booking_attempts(request_id uuid PRIMARY KEY,state text,tracking_number text,payload_body text);
    CREATE TABLE public.postex_pickup_policy(singleton boolean PRIMARY KEY CHECK(singleton),
      draft_mode text,booking_enabled boolean NOT NULL CHECK(NOT booking_enabled),
      revision integer,invoice_division integer CHECK(invoice_division IN (0,1)),
      updated_by uuid,updated_at timestamptz);
    CREATE TABLE public.courier_providers(id uuid PRIMARY KEY,provider_code text,country_code text);
    CREATE TABLE public.shipments(id uuid PRIMARY KEY,order_id uuid,vendor_id uuid,
      warehouse_id uuid,courier_provider_id uuid,shipment_number text,tracking_number text,
      currency text,cod_amount numeric(18,2),status text,booked_at timestamptz);
    CREATE TABLE public.shipment_items(shipment_id uuid,order_id uuid,vendor_id uuid,order_item_id uuid,quantity integer);
    CREATE TABLE public.fixture_mapping(id uuid PRIMARY KEY,ready boolean);
    CREATE FUNCTION public.cp_order_portal_actor(p_mode text)
    RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog','pg_temp' AS $fn$
    BEGIN
      IF p_mode<>'admin' OR current_setting('fixture.aal',true) IS DISTINCT FROM 'aal2'
         OR current_setting('fixture.kind',true) IS DISTINCT FROM 'superadmin'
      THEN RAISE EXCEPTION 'Superadmin MFA required' USING ERRCODE='42501'; END IF;
      RETURN current_setting('fixture.actor')::uuid;
    END;$fn$;
    REVOKE ALL ON FUNCTION public.cp_order_portal_actor(text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.cp_order_portal_actor(text) TO criticpick_order_executor;
    CREATE FUNCTION public.cp_postex_plan_eligible(p_request uuid,p_actor uuid)
    RETURNS boolean LANGUAGE sql STABLE AS $fn$
      SELECT EXISTS(SELECT 1 FROM public.order_logistics_requests
        WHERE id=p_request AND status='requested' AND vendor_id<>p_actor)
    $fn$;
    CREATE FUNCTION public.cp_logistics_mapping_ready(p_warehouse uuid)
    RETURNS boolean LANGUAGE sql STABLE AS $fn$
      SELECT EXISTS(SELECT 1 FROM public.fixture_mapping WHERE id=p_warehouse AND ready)
    $fn$;
    INSERT INTO public.orders VALUES('${order}','${customer}','PKR',3750);
    INSERT INTO public.order_logistics_requests VALUES(
      '${request}','${order}','${vendor}','${warehouse}','${item}',1,'requested');
    INSERT INTO public.postex_booking_plans VALUES('${request}','${order}','${reference}');
    INSERT INTO public.postex_pickup_policy VALUES(true,'vendor',false,1,NULL,'${admin}',now());
    INSERT INTO public.courier_providers VALUES('${provider}','POSTEX','PK');
    INSERT INTO public.fixture_mapping VALUES('${warehouse}',true);
  `);

  for(const table of ['orders','order_logistics_requests','postex_booking_plans','postex_pickup_policy',
    'postex_booking_attempts','courier_providers','shipments','shipment_items','fixture_mapping']){
    await db.exec(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;
      CREATE POLICY fixture_read ON public.${table} FOR SELECT
      TO criticpick_order_executor USING(true);`);
    if(table!=='postex_booking_attempts')await db.exec('GRANT SELECT ON public.'+table+' TO criticpick_order_executor');
  }
  await db.exec(`
    GRANT SELECT(request_id,state,tracking_number) ON public.postex_booking_attempts TO criticpick_order_executor;
    GRANT UPDATE(draft_mode,revision,updated_by,updated_at) ON public.postex_pickup_policy TO criticpick_order_executor;
    CREATE POLICY fixture_draft_update ON public.postex_pickup_policy FOR UPDATE TO criticpick_order_executor
      USING(singleton AND NOT booking_enabled) WITH CHECK(singleton AND NOT booking_enabled);
  `);

  await noCreate();
  await db.exec(migration);
  await noCreate();
  await db.exec(rollback);
  await db.exec(migration);
  await noCreate();
  console.log('PASS: Restricted-role installation, rollback and reapplication');

  await claims();
  let state=await ctx();
  assert(validParcelContext(state,request));
  assert.equal(state.measurement,null);
  assert.equal(state.weightUnit,null);
  assert.equal(state.invoiceDivision,null);
  assert.equal(state.bookingEnabled,false);
  assert.equal(state.canEdit,true);
  assert.equal(state.canConfigure,true);
  assert.equal(await readShipment(),null);

  for(const role of ['anon','service_role']) {
    await assert.rejects(rpc('cp_admin_postex_parcel_context',[request],role),/permission denied/);
    await assert.rejects(rpc('cp_admin_postex_verified_shipment',[request],role),/permission denied/);
  }
  await assert.rejects(asRole('authenticated',()=>db.query('SELECT * FROM public.postex_parcel_measurements')),/permission denied/);
  await assert.rejects(asRole('authenticated',()=>db.query('UPDATE public.postex_pickup_policy SET booking_enabled=true')),/permission denied/);
  await claims(admin,'aal1');
  await assert.rejects(ctx,/MFA required/);
  await assert.rejects(()=>measure(0,1150,1),/MFA required/);
  await claims(admin,'aal2','customer');
  await assert.rejects(()=>config(1,'kg',0),/MFA required/);
  await claims(vendor);
  await assert.rejects(ctx,/Proposal unavailable/);
  await claims(customer);
  await assert.rejects(ctx,/Proposal unavailable/);
  await claims();
  console.log('PASS: Admin MFA, direct-table denial and actor-conflict controls');

  const cfg=await config(1,'kg',0);
  assert(savedCarrierDraft(cfg,{p_revision:1,p_weight_unit:'kg',p_invoice_division:0}));
  await assert.rejects(()=>config(1,'g',1),/changed/);
  await assert.rejects(()=>config(2,'lb',0),/Invalid carrier draft/);
  await assert.rejects(()=>config(2,'kg',2),/Invalid carrier draft/);
  assert.equal((await ctx()).policyRevision,2);
  assert.equal((await ctx()).bookingEnabled,false);
  await assert.rejects(db.exec('UPDATE public.postex_pickup_policy SET booking_enabled=true'));
  console.log('PASS: Versioned draft configuration, hard booking lock preserved');

  const m=await measure(0,1150,1);
  assert(savedParcel(m,{p_request:request,p_expected_revision:0,p_weight_grams:1150,p_pieces:1}));
  await assert.rejects(()=>measure(0,1200,1),/revision changed/);
  await assert.rejects(()=>measure(1,0,1),/Invalid packed parcel/);
  await assert.rejects(()=>measure(1,1000,100),/Invalid packed parcel/);
  await assert.rejects(()=>measure(0,1000,1,uid(90)),/Proposal unavailable/);
  await db.exec('UPDATE public.fixture_mapping SET ready=false');
  await assert.rejects(()=>measure(1,1200,1),/unavailable/);
  await db.exec('UPDATE public.fixture_mapping SET ready=true');
  await db.exec("UPDATE public.order_logistics_requests SET status='withdrawn'");
  await assert.rejects(()=>measure(1,1200,1),/unavailable/);
  await db.exec("UPDATE public.order_logistics_requests SET status='requested'");
  assert.equal((await measure(1,1200,1)).revision,2);
  state=await ctx();
  assert(validParcelContext(state,request));
  assert.equal(state.measurement.weightGrams,1200);
  assert.equal(state.measurement.pieces,1);
  const {rows:[count]}=await db.query('SELECT count(*) AS n FROM public.postex_booking_attempts');
  assert.equal(Number(count.n),0);
  console.log('PASS: Actual parcel record, stale revision, eligibility and no booking side effect');

  // Synthetic carrier evidence is inserted ONLY in this isolated fixture.
  await db.exec(`
    INSERT INTO public.postex_booking_attempts VALUES('${request}','tracking_received','${track}','fixture');
    INSERT INTO public.shipments VALUES('${shipment}','${order}','${vendor}','${warehouse}','${provider}',
      '${reference}','${track}','PKR',3750,'booked',now());
    INSERT INTO public.shipment_items VALUES('${shipment}','${order}','${vendor}','${item}',1);
  `);
  assert.equal(await readShipment(),null);
  await assert.rejects(()=>measure(2,1100,1),/unavailable/);
  await assert.rejects(()=>config(2,'g',1),/changed/);
  await db.exec("UPDATE public.postex_booking_attempts SET state='identity_matched'");
  const verified=await readShipment();
  assert(verifiedShipment(verified,request));
  assert.equal(verified.totalMinor,375000);
  assert.equal(verified.trackingNumber,track);
  await db.exec('UPDATE public.shipments SET cod_amount=3700');
  assert.equal(await readShipment(),null);
  await db.exec('UPDATE public.shipments SET cod_amount=3750');
  await db.exec('UPDATE public.shipment_items SET quantity=2');
  assert.equal(await readShipment(),null);
  await db.exec('UPDATE public.shipment_items SET quantity=1');
  await claims(vendor);
  assert.equal(await readShipment(),null);
  await claims();
  console.log('PASS: Verified shipment identity, COD, allocation and attempt freeze');

  await assert.rejects(db.exec(rollback),/rollback blocked/);
  await db.exec('ROLLBACK');
  assert(validParcelContext(await ctx(),request));
  console.log('PASS: Configured-state rollback blocked');
  console.log('ALL POSTEX PARCEL PREPARATION TESTS PASSED');
}finally{
  await db.close();
}
