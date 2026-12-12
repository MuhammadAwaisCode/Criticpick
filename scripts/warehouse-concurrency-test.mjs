// Disposable local PostgreSQL only. Never loads .env or connects to Supabase.
import assert from 'node:assert/strict';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
const require = createRequire(import.meta.url);
const { default: EmbeddedPostgres } = await import(require.resolve('embedded-postgres'));
const root = await mkdtemp(join(tmpdir(), 'cp-warehouse-race-'));
const pg = new EmbeddedPostgres({ databaseDir: join(root,'db'), user:'postgres', password:randomBytes(32).toString('hex'), port:55439, persistent:false, authMethod:'scram-sha-256', postgresFlags:['-c','listen_addresses=127.0.0.1'], onLog:()=>{} });
const owner='80000000-0000-0000-0000-000000000001';
const wid='80000000-0000-0000-0000-000000000003';
const oid='80000000-0000-0000-0000-000000000004';
const clients=[];
let started=false;
const fixture=`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE authenticator;
CREATE SCHEMA criticpick_private;
CREATE FUNCTION criticpick_private.session_uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('test.actor',true)::uuid $$;
CREATE FUNCTION public.cp_catalog_vendor_access(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT $1=criticpick_private.session_uid() $$;
CREATE TABLE public.vendors(id uuid PRIMARY KEY);
CREATE TABLE public.vendor_warehouses(id uuid PRIMARY KEY,vendor_id uuid NOT NULL REFERENCES public.vendors(id), warehouse_name varchar(150) NOT NULL,contact_name varchar(150) NOT NULL,contact_phone varchar(16) NOT NULL,address_line_1 varchar(255) NOT NULL,address_line_2 varchar(255),city varchar(100) NOT NULL,state varchar(100),postal_code varchar(20),country_code text NOT NULL,is_active boolean NOT NULL DEFAULT true,updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(id,vendor_id));
ALTER TABLE public.vendor_warehouses ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.orders(id uuid PRIMARY KEY,cancelled_at timestamptz,fulfilled_at timestamptz);
CREATE TABLE public.shipments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),warehouse_id uuid NOT NULL REFERENCES public.vendor_warehouses(id),order_id uuid NOT NULL REFERENCES public.orders(id),status text NOT NULL);
CREATE TABLE public.order_logistics_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),warehouse_id uuid REFERENCES public.vendor_warehouses(id),order_id uuid REFERENCES public.orders(id),status text,request_kind text);
CREATE TABLE public.cp_checkout_pricing_revisions(id uuid PRIMARY KEY,enabled boolean NOT NULL DEFAULT false);
CREATE TABLE public.cp_checkout_product_terms(warehouse_id uuid REFERENCES public.vendor_warehouses(id),revision_id uuid REFERENCES public.cp_checkout_pricing_revisions(id),product_id uuid);
CREATE TABLE public.warehouse_courier_mappings(warehouse_id uuid REFERENCES public.vendor_warehouses(id),is_active boolean,registration_status text);
`;
async function connection(){const c=pg.getPgClient();await c.connect();clients.push(c);await c.query("SET statement_timeout='15s'; SET lock_timeout='10s'");return c;}
async function waitBlocked(observer, waiter, blocker){for(let i=0;i<50;i++){const r=await observer.query('SELECT $2::int=ANY(pg_blocking_pids($1::int)) AS blocked',[waiter,blocker]);if(r.rows[0].blocked)return;await sleep(50);}throw Error('Expected transaction blocking was not observed');}
const settled=p=>p.then(value=>({value}),error=>({error}));
try{
 await pg.initialise();await pg.start();started=true;
 const admin=await connection(),writer=await connection(),retire=await connection();
 const addr=await admin.query('SELECT inet_server_addr()::text AS host,inet_server_port() AS port');assert.equal(addr.rows[0].host,'127.0.0.1');assert.equal(addr.rows[0].port,55439);
 await admin.query(fixture);
 await admin.query(await readFile(resolve(process.argv[2]||'scripts/warehouse-management/01-warehouse-management.sql'),'utf8'));
 await admin.query('INSERT INTO public.vendors VALUES($1)',[owner]);
 await admin.query('INSERT INTO public.orders(id) VALUES($1)',[oid]);
 await retire.query('SET ROLE authenticated');await retire.query("SELECT set_config('test.actor',$1,false)",[owner]);
 const change=async(op,rev,data={})=> (await retire.query('SELECT public.cp_warehouse_change_v1($1,$2,$3,$4) AS receipt',[op,wid,rev,JSON.stringify(data)])).rows[0].receipt;
 const fields={warehouse_name:'Race fixture',contact_name:'Synthetic vendor',contact_phone:'+923001234567',address_line_1:'Fixture road',city:'Lahore',country_code:'PK'};
 assert.equal((await change('register',0,fields)).revision,1);
 const assign=()=>writer.query("INSERT INTO public.shipments(warehouse_id,order_id,status) VALUES($1,$2,'pending')",[wid,oid]);
 const wp=(await writer.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
 const rp=(await retire.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
 // Assignment commits first: retirement must wait and then reject active dependency.
 await writer.query('BEGIN');await assign();await retire.query('BEGIN');
 const pendingRetire=settled(change('deactivate',1));await waitBlocked(admin,rp,wp);await writer.query('COMMIT');
 assert.equal((await pendingRetire).error?.code,'55006');await retire.query('ROLLBACK');
 assert.equal((await admin.query('SELECT is_active FROM public.vendor_warehouses WHERE id=$1',[wid])).rows[0].is_active,true);
 console.log('PASS: committed active shipment blocks retirement.');
 // Completed historical shipment stays; retirement can now succeed.
 await admin.query("UPDATE public.shipments SET status='delivered' WHERE warehouse_id=$1",[wid]);
 await retire.query('BEGIN');assert.equal((await change('deactivate',1)).warehouse.is_active,false);
 await writer.query('BEGIN');const pendingAssign=settled(assign());await waitBlocked(admin,wp,rp);await retire.query('COMMIT');
 assert.equal((await pendingAssign).error?.code,'23514');await writer.query('ROLLBACK');
 assert.equal((await admin.query('SELECT count(*)::int AS n FROM public.shipments WHERE warehouse_id=$1',[wid])).rows[0].n,1);
 console.log('PASS: committed retirement rejects waiting assignment and preserves historical shipment.');
 assert.equal((await change('activate',2)).warehouse.is_active,true);
 await assign();console.log('PASS: reactivated warehouse accepts assignments.');
 console.log('PASS: targeted two-session warehouse concurrency fixture.');
}catch(e){console.error('FAIL:',e.code||'',e.message);process.exitCode=1;}
finally{for(const c of clients){try{await c.query('ROLLBACK');}catch{}try{await c.end();}catch{}}if(started)await pg.stop();}
