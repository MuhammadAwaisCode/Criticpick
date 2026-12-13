// Isolated PostgreSQL fixture. Never connects to Supabase.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
if (!process.argv[2]) throw Error('Pass local PGlite entry path');
const {PGlite}=await import(pathToFileURL(resolve(process.argv[2])).href);
const db=await PGlite.create();
const source=f=>readFile(new URL(f,import.meta.url),'utf8');
const uid=n=>`90000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [vendor,other,writer,wrongWriter,product,foreign,approved,quotaProduct]=[1,2,3,4,5,6,7,8].map(uid);
const path=(n,p=product,v=vendor)=>`${v}/${p}/${uid(n)}.webp`;
const role='cp_product_media_writer';
const scalar=async(sql,args=[])=>(await db.query(sql,args)).rows[0].r;
const log=s=>console.log('PASS: '+s);
async function session(id,r='authenticated'){
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id,role:r})]);
  await db.exec(`SET ROLE ${r}`);
}
const reserve=(p,n)=>scalar('SELECT public.cp_reserve_product_image($1,$2) r',[p,uid(n)]);
const allowed=f=>scalar('SELECT public.cp_media_writer_path_allowed($1) r',[f]);
const insert=(f,bucket='product-image-drafts')=>db.query(`INSERT INTO storage.objects(bucket_id,name,version,updated_at,metadata) VALUES($1,$2,'v1',now(),'{"size":123,"mimetype":"image/webp"}')`,[bucket,f]);
const deny=(promise,code='42501')=>assert.rejects(promise,e=>e.code===code);
const forward=await source('07-media-upload-reservations.sql');
const rollback=await source('rollback/07-media-upload-reservations.rollback.sql');
try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE authenticator;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
    CREATE FUNCTION public.is_superadmin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,role text,email_confirmed_at timestamptz);
    CREATE TABLE public.vendors(id uuid PRIMARY KEY,user_id uuid,is_approved boolean,account_status text);
    CREATE TABLE public.profiles(id uuid PRIMARY KEY,status text);
    CREATE TABLE public.roles(id integer PRIMARY KEY,name text);
    CREATE TABLE public.user_roles(user_id uuid,role_id int);
    CREATE TABLE public.products(id uuid PRIMARY KEY,vendor_id uuid,currency text,is_approved boolean);
    CREATE TABLE public.product_images(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid,storage_bucket text,storage_path text);
    CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,version text,updated_at timestamptz,metadata jsonb,archived_at timestamptz,is_delete_marker boolean DEFAULT false,UNIQUE(bucket_id,name));
    CREATE TABLE public.product_image_validation_receipts(storage_path text PRIMARY KEY,object_identity jsonb,sha256_hex text,validated_at timestamptz DEFAULT now());
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE POLICY fixture_public_read ON storage.objects FOR SELECT TO PUBLIC USING(bucket_id='product-images');
    INSERT INTO auth.users VALUES('${vendor}','authenticated',now()),('${other}','authenticated',now());
    INSERT INTO public.vendors VALUES('${vendor}','${vendor}',true,'active'),('${other}','${other}',true,'active');
    INSERT INTO public.profiles VALUES('${vendor}','active'),('${other}','active');
    INSERT INTO public.roles VALUES(1,'vendor');
    INSERT INTO public.user_roles VALUES('${vendor}',1),('${other}',1);
    INSERT INTO public.products VALUES('${product}','${vendor}','PKR',false),('${foreign}','${other}','PKR',false),('${approved}','${vendor}','PKR',true),('${quotaProduct}','${vendor}','PKR',false);
    INSERT INTO storage.objects(bucket_id,name) VALUES('product-images','public-fixture.webp');
  `);
  await db.exec("CREATE OR REPLACE FUNCTION public.cp_catalog_vendor_access(p_vendor_id uuid)\n RETURNS boolean\n LANGUAGE sql\n STABLE SECURITY DEFINER\n SET search_path TO 'pg_catalog', 'pg_temp'\nAS $function$\n    SELECT\n        COALESCE(\n            auth.jwt()->>'role' = 'authenticated',\n            false\n        )\n        AND (\n            public.is_superadmin()\n            OR COALESCE(\n                auth.uid() = p_vendor_id,\n                false\n            )\n        )\n        AND EXISTS (\n            SELECT 1\n            FROM public.vendors v\n            JOIN public.profiles p\n                ON p.id = v.id\n            JOIN auth.users u\n                ON u.id = v.id\n            JOIN public.user_roles ur\n                ON ur.user_id = v.id\n            JOIN public.roles r\n                ON r.id = ur.role_id\n            WHERE v.id = p_vendor_id\n              AND v.user_id = v.id\n              AND v.is_approved IS TRUE\n              AND v.account_status = 'active'\n              AND p.status = 'active'\n              AND u.email_confirmed_at IS NOT NULL\n              AND r.name = 'vendor'\n        );\n$function$;");
  await db.exec("CREATE OR REPLACE FUNCTION public.cp_product_image_object_identity(p_path text)\n RETURNS jsonb\n LANGUAGE sql\n STABLE SECURITY DEFINER\n SET search_path TO 'pg_catalog', 'pg_temp'\nAS $function$\n SELECT CASE WHEN count(*)=1 THEN (jsonb_agg(jsonb_build_object('id',o.id,'version',o.version,'updated_at',o.updated_at,'size',o.metadata->>'size')))->0 ELSE NULL END\n FROM storage.objects o WHERE o.bucket_id='product-image-drafts' AND o.name=p_path AND o.archived_at IS NULL AND o.is_delete_marker IS FALSE\n AND o.version IS NOT NULL AND o.updated_at IS NOT NULL AND o.metadata->>'mimetype'='image/webp'\n AND p_path COLLATE \"C\" ~ '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/){2}[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]webp$'\n AND CASE WHEN o.metadata->>'size' ~ '^[0-9]{1,10}$' THEN (o.metadata->>'size')::bigint BETWEEN 1 AND 3145728 ELSE false END;\n$function$;");
  await db.exec(`REVOKE ALL ON FUNCTION public.cp_catalog_vendor_access(uuid), public.cp_product_image_object_identity(text) FROM PUBLIC;`);
  await db.exec(await source('06-product-media-writer.sql'));
  await db.exec(forward);
  log('complete forward migration; writer inactive');
  await db.exec(rollback);
  await db.exec(forward);
  log('complete pre-activation rollback and migration reapplication');

  await session(vendor);
  const first=await reserve(product,10);
  assert.equal(first,path(10));
  assert.equal(await reserve(product,10),first);
  await deny(reserve(foreign,11));
  await deny(reserve(approved,11));
  await deny(allowed(first));
  await deny(db.query('SELECT * FROM cp_product_media.reservations'));
  await deny(db.query('SELECT * FROM public.product_image_validation_receipts'));
  await session(other);
  await deny(reserve(product,10));
  await session(null,'anon');
  await deny(reserve(product,11));
  log('reservation ownership, approved-product rejection, idempotency, private tables and anonymous denial');

  await db.exec('RESET ROLE');
  await db.query('UPDATE auth.users SET email_confirmed_at=NULL WHERE id=$1',[vendor]);
  await session(vendor);
  await deny(reserve(product,12));
  await db.exec('RESET ROLE');
  await db.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1',[vendor]);
  await db.query("UPDATE public.vendors SET account_status='suspended' WHERE id=$1",[vendor]);
  await session(vendor);
  await deny(reserve(product,12));
  await db.exec('RESET ROLE');
  await db.query("UPDATE public.vendors SET account_status='active' WHERE id=$1",[vendor]);
  log('unconfirmed and suspended vendors cannot reserve');

  // Simulated activation in the fixture only; no real auth account or token is created.
  await db.query('INSERT INTO auth.users VALUES($1,$3,now()),($2,$3,now())',[writer,wrongWriter,role]);
  await session(writer,role);
  assert.equal(await allowed(first),false);
  await deny(insert(first));
  await db.exec('RESET ROLE');
  await db.query('UPDATE cp_product_media.writer_binding SET writer_id=$1',[writer]);
  await session(wrongWriter,role);
  assert.equal(await allowed(first),false);
  await deny(insert(first));
  await session(writer,role);
  assert.equal(await allowed(first),true);
  assert.equal(await allowed(path(90)),false);
  await deny(insert(path(90)));
  await deny(insert(first,'product-images'));
  assert.equal(await scalar("SELECT count(*)::int r FROM storage.objects WHERE bucket_id='product-images'"),0);
  await insert(first);
  assert.equal(await scalar('SELECT count(*)::int r FROM storage.objects'),1);
  await deny(db.query("UPDATE storage.objects SET version='v2' WHERE name=$1",[first]));
  await deny(db.query('DELETE FROM storage.objects WHERE name=$1',[first]));
  await deny(db.query('SELECT * FROM public.product_image_validation_receipts'));
  log('bound writer only: reserved bucket/path insert and read; no public-bucket access, overwrite, deletion or receipt-table access');

  const identity=await scalar('SELECT public.cp_media_writer_object_identity($1) r',[first]);
  assert.ok(identity);
  await deny(scalar('SELECT public.cp_media_writer_object_identity($1) r',[path(90)]));
  const record=(obj,hash='a'.repeat(64))=>scalar('SELECT public.cp_media_writer_record_validation($1,$2::jsonb,$3) r',[first,JSON.stringify(obj),hash]);
  await assert.rejects(record({...identity,version:'bad'}),/Invalid validation receipt/);
  await assert.rejects(record(identity,'bad'),/Invalid validation receipt/);
  assert.equal(await record(identity),true);
  await db.exec('RESET ROLE');
  assert.equal(await scalar('SELECT count(*)::int r FROM public.product_image_validation_receipts'),1);
  await db.query("UPDATE storage.objects SET version='v2' WHERE name=$1",[first]);
  await session(writer,role);
  await assert.rejects(record(identity),/Invalid validation receipt/);
  await db.exec('RESET ROLE');
  await db.query("UPDATE public.vendors SET account_status='suspended' WHERE id=$1",[vendor]);
  await session(writer,role);
  assert.equal(await allowed(first),false);
  await deny(record(identity));
  await db.exec('RESET ROLE');
  await db.query("UPDATE public.vendors SET account_status='active' WHERE id=$1",[vendor]);
  await db.query("UPDATE auth.users SET email_confirmed_at=NULL WHERE id=$1",[vendor]);
  await session(writer,role);
  assert.equal(await allowed(first),false);
  await db.exec('RESET ROLE');
  await db.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1',[vendor]);
  log('trusted receipt validation, changed identity and vendor reauthorization');

  // Registered image counts once, even with an active reservation.
  await db.query("INSERT INTO public.product_images(product_id,storage_bucket,storage_path) VALUES($1,'product-image-drafts',$2)",[product,first]);
  await session(vendor);
  for(let n=20;n<29;n++) await reserve(product,n);
  await assert.rejects(reserve(product,29),/Maximum ten product images/);
  await db.exec('RESET ROLE');
  await db.query("UPDATE cp_product_media.reservations SET reserved_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' WHERE path=$1",[path(20)]);
  await session(writer,role);
  assert.equal(await allowed(path(20)),false);
  await deny(insert(path(20)));
  await session(vendor);
  await assert.rejects(reserve(product,20),/Upload reservation expired/);
  await reserve(product,29);
  log('ten-image cap, registered-image deduplication, expiration and replacement reservation');

  await db.exec('RESET ROLE');
  await db.exec('DELETE FROM cp_product_media.reservations'); // fixture only
  for (let n=100;n<130;n++) await db.query("INSERT INTO cp_product_media.reservations VALUES($1,$2,$3,now()-interval '20 minutes',now()-interval '10 minutes')",[path(n,quotaProduct),vendor,quotaProduct]);
  await session(vendor);
  await assert.rejects(reserve(quotaProduct,400),/Upload quota exceeded/);
  await db.exec('RESET ROLE');
  await db.exec('DELETE FROM cp_product_media.reservations');
  for (let n=100;n<250;n++) await db.query("INSERT INTO cp_product_media.reservations VALUES($1,$2,$3,now()-interval '3 hours',now()-interval '2 hours')",[path(n,quotaProduct),vendor,quotaProduct]);
  await session(vendor);
  await assert.rejects(reserve(quotaProduct,400),/Upload quota exceeded/);
  log('hourly and daily quota guards');

  await db.exec('RESET ROLE');
  await assert.rejects(db.exec(rollback),/Writer activation requires a separate recovery plan/);
  await db.exec('ROLLBACK;');
  await db.query('DELETE FROM auth.users WHERE role=$1',[role]);
  await assert.rejects(db.exec(rollback),/Writer binding or reservations exist/);
  await db.exec('ROLLBACK;');
  // Deliberately clear synthetic data only to exercise pre-activation recovery.
  await db.exec('UPDATE cp_product_media.writer_binding SET writer_id=NULL; DELETE FROM cp_product_media.reservations;');
  await db.exec(rollback);
  await db.exec(forward);
  log('rollback refuses activated or nonempty state; empty-state rollback and reapply');
  console.log('PM-10B.3: ALL ISOLATED MEDIA RESERVATION TESTS PASSED');
} finally {await db.close();}
