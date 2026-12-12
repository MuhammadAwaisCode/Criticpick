import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

// Pass the absolute PGlite index.js path. This test never opens a network database.
const {PGlite} = await import(pathToFileURL(process.argv[2]));
const db = await PGlite.create();
const evidence = JSON.parse(await readFile('scripts/evidence/warehouse-contract-evidence.json','utf8'));
const owner = '80000000-0000-0000-0000-000000000001';
const other = '80000000-0000-0000-0000-000000000002';
const warehouse = '80000000-0000-0000-0000-000000000003';
try {
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE authenticator;
 CREATE SCHEMA criticpick_private; CREATE TABLE public.vendors(id uuid PRIMARY KEY);
 CREATE FUNCTION criticpick_private.session_uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('test.actor',true)::uuid $$;
 CREATE FUNCTION public.cp_catalog_vendor_access(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT $1=criticpick_private.session_uid() $$;`);
 const columns=evidence.columns.map(c=>[c.column_name,c.data_type+(c.character_maximum_length?'('+c.character_maximum_length+')':''),c.is_nullable==='NO'?'NOT NULL':'',c.column_default?'DEFAULT '+c.column_default:''].join(' '));
 const constraints=evidence.constraints.filter(c=>c.table==='vendor_warehouses').map(c=>'CONSTRAINT '+c.name+' '+c.definition);
 await db.exec('CREATE TABLE public.vendor_warehouses ('+[...columns,...constraints].join(',')+'); ALTER TABLE public.vendor_warehouses ENABLE ROW LEVEL SECURITY;');
 // Restore the deployed logistics grants, policies and legacy RPC bodies on the fixture.
 await db.exec('CREATE ROLE criticpick_logistics_executor; CREATE ROLE criticpick_order_executor;');
 for(const grant of evidence.column_grants.filter(g=>g.grantee==='criticpick_logistics_executor')) {
   await db.exec('GRANT '+grant.privilege_type+' ('+grant.column_name+') ON public.vendor_warehouses TO criticpick_logistics_executor');
 }
 for(const policy of evidence.policies) {
   await db.exec('CREATE POLICY '+policy.policyname+' ON public.vendor_warehouses FOR '+policy.cmd+' TO '+policy.roles.join(',')+
     (policy.qual?' USING ('+policy.qual+')':'')+(policy.with_check?' WITH CHECK ('+policy.with_check+')':''));
 }
 for(const f of evidence.functions.filter(f=>/^(list_vendor_warehouses|register_vendor_warehouse)\(/.test(f.signature))) {
   await db.exec(f.definition+'; ALTER FUNCTION public.'+f.signature+' OWNER TO criticpick_logistics_executor;');
 }
 await db.exec(`CREATE TABLE orders(id uuid PRIMARY KEY,cancelled_at timestamptz,fulfilled_at timestamptz);
 CREATE TABLE cp_checkout_pricing_revisions(id uuid PRIMARY KEY,enabled boolean);
 CREATE TABLE cp_checkout_product_terms(warehouse_id uuid,revision_id uuid,product_id uuid);
 CREATE TABLE shipments(warehouse_id uuid,order_id uuid,status text DEFAULT 'pending');
 CREATE TABLE order_logistics_requests(warehouse_id uuid,order_id uuid,status text,request_kind text);
 CREATE TABLE warehouse_courier_mappings(warehouse_id uuid,is_active boolean,registration_status text);`);
 await db.exec(await readFile('scripts/warehouse-management/01-warehouse-management.sql','utf8'));
 await db.query('INSERT INTO public.vendors VALUES ($1),($2)',[owner,other]);
 await db.exec('SET ROLE authenticated');
 const actor=id=>db.query("SELECT set_config('test.actor',$1,false)",[id]);
 const page=async()=>(await db.query('SELECT public.cp_warehouse_page_v1(0) AS result')).rows[0].result;
 const change=async(op,rev,data={},id=warehouse)=>(await db.query('SELECT public.cp_warehouse_change_v1($1,$2,$3,$4) AS result',[op,id,rev,JSON.stringify(data)])).rows[0].result;
 const fields={warehouse_name:'Depot',contact_name:'Owner',contact_phone:'+923001234567',city:'Berlin',address_line_1:'Old Road',country_code:'DE'};
 await actor(owner);
 assert.deepEqual((await page()).rows,[]);
 await assert.rejects(db.query('SELECT * FROM public.vendor_warehouses'));
 await assert.rejects(change('register',0,{...fields,country_code:'EU'}));
 await assert.rejects(change('register',0,{...fields,contact_phone:'123'}));
 assert.equal((await change('register',0,fields)).revision,1);
 assert.equal((await change('register',0,fields)).replayed,true);
 await assert.rejects(change('register',1,{...fields,city:'Hamburg'}));
 await assert.rejects(change('primary',0));
 assert.equal((await change('primary',1)).primary_id,warehouse);
 const edits={warehouse_name:'New label',contact_name:'Manager',contact_phone:'+493012345678',requested_markets:['GB','EU']};
 await assert.rejects(change('edit',2,{...edits,requested_markets:['XX']}));
 await assert.rejects(change('edit',2,{...edits,address_line_1:'New Road'}));
 assert.deepEqual((await change('edit',2,edits)).warehouse.requested_markets,['EU','GB']);
 assert.equal((await page()).primary.warehouse_name,'New label');
 const domestic=async()=>(await db.query('SELECT public.list_vendor_warehouses($1,50,0) AS rows',[owner])).rows;
 assert.ok(!JSON.stringify(await domestic()).includes(warehouse),'legacy Pakistan list exposed international warehouse');
 assert.equal((await change('deactivate',3)).primary_id,null);
 await assert.rejects(change('primary',4));
 assert.equal((await change('activate',4)).warehouse.is_active,true);
 await actor(other);
 assert.deepEqual((await page()).rows,[]);
 await assert.rejects(change('edit',0,edits));
 await db.exec('RESET ROLE');
 const dispatch=(await db.query('SELECT * FROM public.vendor_warehouses')).rows[0];
 assert.equal(dispatch.contact_name,'Owner'); assert.equal(dispatch.warehouse_name,'Depot'); assert.equal(dispatch.address_line_1,'Old Road');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM cp_warehouse.events')).rows[0].n,5);
 await db.query('INSERT INTO public.shipments VALUES($1)',[warehouse]);
 await actor(owner);await db.exec('SET ROLE authenticated');await assert.rejects(change('deactivate',5),{code:'55006'});
 await db.exec("RESET ROLE; UPDATE shipments SET status='delivered'; SET ROLE authenticated");
 await change('deactivate',5);
 await db.exec('RESET ROLE');
 for(const table of ['shipments','order_logistics_requests','warehouse_courier_mappings','cp_checkout_product_terms']){
  await assert.rejects(db.query('INSERT INTO '+table+'(warehouse_id) VALUES($1)',[warehouse]),{code:'23514'});
 }
 await assert.rejects(db.exec("UPDATE shipments SET status='pending'"),{code:'23514'});
 console.log('Embedded PostgreSQL warehouse migration, privileges, RLS, receipts, idempotency, revision conflicts, market requests and dispatch immutability passed.');
} finally { await db.close(); }

