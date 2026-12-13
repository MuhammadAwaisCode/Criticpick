// PM-10B.2: isolated fixture tests; never connects to Supabase.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
if (!process.argv[2]) throw Error('Pass local PGlite entry path');
const { PGlite } = await import(pathToFileURL(resolve(process.argv[2])).href);
const db = await PGlite.create();
const source = name => readFile(new URL(name, import.meta.url), 'utf8');
const scalar = async (sql, args=[]) => (await db.query(sql,args)).rows[0].r;
const uid = n => `90000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [vendor, other, product, foreign, approved] = [1,2,3,4,5].map(uid);
const path = (n,p=product,v=vendor) => `${v}/${p}/${uid(n)}.webp`;
const role = 'criticpick_image_executor';
async function session(actor, jwtRole='authenticated') {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({role:jwtRole,sub:actor})]);
  await db.exec(`SET ROLE ${jwtRole}`);
}
const register = (p, file, order=0) => scalar('SELECT public.register_product_image($1,$2,NULL,$3) r',[p,file,order]);
const deny = (promise, message, code) => assert.rejects(promise,e=>(!message||e.message===message)&&(!code||e.code===code));
const log = s => console.log('PASS: '+s);
// Exact previously exported media functions; schema and identity provider are fixtures.
const baseline = {
  "cp_draft_image_path_allowed": "CREATE OR REPLACE FUNCTION public.cp_draft_image_path_allowed(p_path text)\n RETURNS boolean\n LANGUAGE plpgsql\n STABLE SECURITY DEFINER\n SET search_path TO 'pg_catalog', 'pg_temp'\nAS $function$\nDECLARE\n    v_vendor_id uuid;\n    v_product_id uuid;\nBEGIN\n    IF p_path IS NULL\n       OR p_path COLLATE \"C\" !~\n          '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/){2}[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$'\n    THEN\n        RETURN false;\n    END IF;\n\n    v_vendor_id :=\n        split_part(p_path,'/',1)::uuid;\n\n    v_product_id :=\n        split_part(p_path,'/',2)::uuid;\n\n    IF public.cp_catalog_vendor_access(v_vendor_id)\n       IS DISTINCT FROM true\n    THEN\n        RETURN false;\n    END IF;\n\n    RETURN EXISTS (\n        SELECT 1\n        FROM public.products p\n        WHERE p.id = v_product_id\n          AND p.vendor_id = v_vendor_id\n          AND p.currency = 'PKR'\n          AND p.is_approved IS FALSE\n    );\nEND;\n$function$;",
  "cp_draft_image_object_exists": "CREATE OR REPLACE FUNCTION public.cp_draft_image_object_exists(p_path text)\n RETURNS boolean\n LANGUAGE sql\n STABLE SECURITY DEFINER\n SET search_path TO 'pg_catalog', 'pg_temp'\nAS $function$\n    SELECT\n        public.cp_draft_image_path_allowed(p_path)\n        AND EXISTS (\n            SELECT 1\n            FROM storage.objects o\n            WHERE o.bucket_id = 'product-image-drafts'\n              AND o.name = p_path\n              AND o.archived_at IS NULL\n              AND o.is_delete_marker IS FALSE\n              AND CASE\n                  WHEN (o.metadata->>'size')\n                       ~ '^[0-9]{1,10}$'\n                  THEN (o.metadata->>'size')::bigint\n                       BETWEEN 1 AND 3145728\n                  ELSE false\n              END\n        );\n$function$;",
  "cp_product_image_object_identity": "CREATE OR REPLACE FUNCTION public.cp_product_image_object_identity(p_path text)\n RETURNS jsonb\n LANGUAGE sql\n STABLE SECURITY DEFINER\n SET search_path TO 'pg_catalog', 'pg_temp'\nAS $function$\n SELECT CASE WHEN count(*)=1 THEN (jsonb_agg(jsonb_build_object('id',o.id,'version',o.version,'updated_at',o.updated_at,'size',o.metadata->>'size')))->0 ELSE NULL END\n FROM storage.objects o WHERE o.bucket_id='product-image-drafts' AND o.name=p_path AND o.archived_at IS NULL AND o.is_delete_marker IS FALSE\n AND o.version IS NOT NULL AND o.updated_at IS NOT NULL AND o.metadata->>'mimetype'='image/webp'\n AND p_path COLLATE \"C\" ~ '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/){2}[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]webp$'\n AND CASE WHEN o.metadata->>'size' ~ '^[0-9]{1,10}$' THEN (o.metadata->>'size')::bigint BETWEEN 1 AND 3145728 ELSE false END;\n$function$;",
  "cp_record_product_image_validation": "CREATE OR REPLACE FUNCTION public.cp_record_product_image_validation(p_path text, p_identity jsonb, p_sha256 text)\n RETURNS boolean\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'pg_catalog', 'pg_temp'\nAS $function$\nBEGIN\n IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Trusted service required' USING ERRCODE='42501'; END IF;\n IF p_identity IS NULL OR p_identity IS DISTINCT FROM public.cp_product_image_object_identity(p_path) OR p_sha256 IS NULL OR p_sha256 COLLATE \"C\" !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Object identity changed or invalid receipt'; END IF;\n IF NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id::text=split_part(p_path,'/',2) AND p.vendor_id::text=split_part(p_path,'/',1) AND p.is_approved IS FALSE AND p.currency='PKR') THEN RAISE EXCEPTION 'Editable draft required'; END IF;\n INSERT INTO public.product_image_validation_receipts(storage_path,object_identity,sha256_hex) VALUES(p_path,p_identity,p_sha256)\n ON CONFLICT(storage_path) DO UPDATE SET object_identity=excluded.object_identity,sha256_hex=excluded.sha256_hex,validated_at=clock_timestamp();\n RETURN true;\nEND$function$;",
  "register_product_image": "CREATE OR REPLACE FUNCTION public.register_product_image(p_product_id uuid, p_storage_path text, p_alt_text text DEFAULT NULL::text, p_sort_order integer DEFAULT 0)\n RETURNS jsonb\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'pg_catalog', 'pg_temp'\nAS $function$\nDECLARE\n    v_vendor_id uuid;\n    v_image_id uuid;\n    v_is_main boolean;\n    v_existing public.product_images%ROWTYPE;\nBEGIN\n    IF public.cp_draft_image_path_allowed(p_storage_path)\n       IS DISTINCT FROM true\n    THEN\n        RAISE EXCEPTION\n            'Authorized draft image access required'\n            USING ERRCODE = '42501';\n    END IF;\n\n    IF p_product_id IS NULL\n       OR split_part(p_storage_path,'/',2)\n          IS DISTINCT FROM p_product_id::text\n    THEN\n        RAISE EXCEPTION 'Image product path mismatch';\n    END IF;\n\n    IF char_length(p_alt_text) > 500 THEN\n        RAISE EXCEPTION 'Image alt text too long';\n    END IF;\n\n    IF p_sort_order IS NULL\n       OR p_sort_order NOT BETWEEN 0 AND 9\n    THEN\n        RAISE EXCEPTION 'Invalid image sort order';\n    END IF;\n\n    -- Serialize image registration for this product.\n\n    SELECT p.vendor_id\n    INTO v_vendor_id\n    FROM public.products p\n    WHERE p.id = p_product_id\n      AND p.is_approved IS FALSE\n      AND p.currency = 'PKR'\n      AND p.vendor_id::text =\n          split_part(p_storage_path,'/',1)\n    FOR NO KEY UPDATE;\n\n    IF NOT FOUND THEN\n        RAISE EXCEPTION\n            'Authorized product draft required'\n            USING ERRCODE = '42501';\n    END IF;\n\n    -- Verify ownership again and confirm that Storage\n    -- contains a current object with valid size metadata.\n\n    IF public.cp_draft_image_object_exists(p_storage_path)\n       IS DISTINCT FROM true\n    THEN\n        RAISE EXCEPTION\n            'Authorized uploaded image not found';\n    END IF;\n\n    -- Identical registration retry returns existing ID.\n\n    SELECT *\n    INTO v_existing\n    FROM public.product_images\n    WHERE storage_bucket = 'product-image-drafts'\n      AND storage_path = p_storage_path;\n\n    IF FOUND THEN\n\n        IF v_existing.product_id\n           IS DISTINCT FROM p_product_id\n           OR v_existing.alt_text\n              IS DISTINCT FROM p_alt_text\n           OR v_existing.sort_order\n              IS DISTINCT FROM p_sort_order\n        THEN\n            RAISE EXCEPTION\n                'Image already registered with different metadata';\n        END IF;\n\n        RETURN jsonb_build_object(\n            'image_id',v_existing.id,\n            'product_id',v_existing.product_id,\n            'storage_bucket',v_existing.storage_bucket,\n            'storage_path',v_existing.storage_path,\n            'is_main',v_existing.is_main,\n            'created',false\n        );\n    END IF;\n\n    IF (\n        SELECT COUNT(*)\n        FROM public.product_images\n        WHERE product_id = p_product_id\n    ) >= 10 THEN\n        RAISE EXCEPTION\n            'Maximum 10 registered images per product';\n    END IF;\n\n    -- First registered image becomes the primary image.\n\n    v_is_main := NOT EXISTS (\n        SELECT 1\n        FROM public.product_images\n        WHERE product_id = p_product_id\n          AND is_main IS TRUE\n    );\n\n    INSERT INTO public.product_images (\n        product_id,\n        image_url,\n        storage_bucket,\n        storage_path,\n        alt_text,\n        sort_order,\n        is_main\n    )\n    VALUES (\n        p_product_id,\n        'storage://product-image-drafts/' ||\n            p_storage_path,\n        'product-image-drafts',\n        p_storage_path,\n        p_alt_text,\n        p_sort_order,\n        v_is_main\n    )\n    RETURNING id INTO v_image_id;\n\n    RETURN jsonb_build_object(\n        'image_id',v_image_id,\n        'product_id',p_product_id,\n        'storage_bucket','product-image-drafts',\n        'storage_path',p_storage_path,\n        'is_main',v_is_main,\n        'created',true\n    );\nEND;\n$function$;"
};

try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE authenticator;
    CREATE ROLE criticpick_image_executor NOLOGIN NOBYPASSRLS NOINHERIT;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    GRANT USAGE ON SCHEMA auth TO authenticated,anon,service_role,criticpick_image_executor;
    GRANT USAGE ON SCHEMA public TO authenticated,anon,service_role,criticpick_image_executor;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
    CREATE TABLE public.products(id uuid PRIMARY KEY,vendor_id uuid,currency text,is_approved boolean);
    CREATE TABLE public.product_images(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid REFERENCES products(id),image_url text,storage_bucket text,storage_path text,alt_text text,sort_order int,is_main boolean);
    CREATE UNIQUE INDEX fixture_image_path ON public.product_images(storage_bucket,storage_path);
    CREATE UNIQUE INDEX fixture_image_primary ON public.product_images(product_id) WHERE is_main IS TRUE;
    CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,version text,updated_at timestamptz,metadata jsonb,archived_at timestamptz,is_delete_marker boolean DEFAULT false,UNIQUE(bucket_id,name));
    CREATE TABLE public.product_image_validation_receipts(storage_path text PRIMARY KEY,object_identity jsonb,sha256_hex text,validated_at timestamptz DEFAULT now());
    -- Simplified account fixture; PM-10A tests cover the real vendor-access helper.
    CREATE FUNCTION public.cp_catalog_vendor_access(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'role'='authenticated' AND auth.uid()=$1 AND $1 IN ('${vendor}'::uuid,'${other}'::uuid) $$;
    ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;
    GRANT SELECT,UPDATE ON public.products TO criticpick_image_executor;
    CREATE POLICY fixture_executor_product ON public.products FOR ALL TO criticpick_image_executor USING(true) WITH CHECK(true);
    GRANT SELECT,INSERT ON public.product_images TO criticpick_image_executor;
    CREATE POLICY cp_image_executor_metadata_read ON public.product_images FOR SELECT TO criticpick_image_executor USING(true);
    INSERT INTO public.products VALUES('${product}','${vendor}','PKR',false),('${foreign}','${other}','PKR',false),('${approved}','${vendor}','PKR',true);
  `);
  for (const name of Object.keys(baseline)) await db.exec(baseline[name]);
  await db.exec(`
    CREATE FUNCTION public.cp_trusted_product_image(p_path text)
    RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'pg_temp'
    AS $function$ SELECT EXISTS(SELECT 1 FROM public.product_image_validation_receipts r WHERE r.storage_path=p_path AND r.object_identity=public.cp_product_image_object_identity(p_path));$function$;
    REVOKE ALL ON FUNCTION public.cp_trusted_product_image(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.cp_draft_image_path_allowed(text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.cp_draft_image_path_allowed(text) TO authenticated,criticpick_image_executor;
    REVOKE ALL ON FUNCTION public.cp_draft_image_object_exists(text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.cp_draft_image_object_exists(text) TO criticpick_image_executor;
    REVOKE ALL ON FUNCTION public.cp_product_image_object_identity(text),public.cp_record_product_image_validation(text,jsonb,text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.cp_product_image_object_identity(text),public.cp_record_product_image_validation(text,jsonb,text) TO service_role;
    ALTER FUNCTION public.register_product_image(uuid,text,text,integer) OWNER TO criticpick_image_executor;
    SET ROLE criticpick_image_executor;
    REVOKE ALL ON FUNCTION public.register_product_image(uuid,text,text,integer) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.register_product_image(uuid,text,text,integer) TO authenticated;
    RESET ROLE;
    CREATE POLICY cp_image_executor_metadata_insert ON public.product_images FOR INSERT TO criticpick_image_executor WITH CHECK(storage_bucket='product-image-drafts' AND public.cp_draft_image_path_allowed(storage_path));
  `);
  const migration = await source('05-trusted-image-registration.sql');
  const rollback = await source('rollback/05-trusted-image-registration.rollback.sql');
  // Full scripts including baseline fingerprints, ownership/ACL guards and verification.
  await db.exec(migration);
  log('complete forward migration and guards');
  async function object(file) {
    await db.exec('RESET ROLE');
    await db.query("INSERT INTO storage.objects(bucket_id,name,version,updated_at,metadata) VALUES('product-image-drafts',$1,'v1',now(),'{\"size\":123,\"mimetype\":\"image/webp\"}')",[file]);
  }
  async function receipt(file) {
    await session(vendor,'service_role');
    const identity=await scalar('SELECT public.cp_product_image_object_identity($1) r',[file]);
    assert.ok(identity);
    assert.equal(await scalar('SELECT public.cp_record_product_image_validation($1,$2::jsonb,$3) r',[file,JSON.stringify(identity),'a'.repeat(64)]),true);
  }
  const first=path(10), second=path(11);
  await object(first);
  await session(vendor);
  await deny(register(product,first),'Trusted image validation required','42501');
  await deny(scalar('SELECT public.cp_trusted_product_image($1) r',[first]),null,'42501');
  await deny(scalar('SELECT public.cp_record_product_image_validation($1,NULL,$2) r',[first,'a'.repeat(64)]),null,'42501');
  log('unvalidated image and direct trusted helper calls denied');
  await receipt(first);
  await session(other);
  await deny(register(product,first),'Authorized draft image access required','42501');
  await session(vendor,'anon');
  await deny(register(product,first),null,'42501');
  await session(vendor);
  await deny(register(approved,path(12,approved)),'Authorized draft image access required','42501');
  await deny(register(product,path(12,foreign,other)),'Authorized draft image access required','42501');
  log('cross-vendor, anonymous and approved product access denied');
  const initial=await register(product,first);
  assert.equal(initial.created,true);assert.equal(initial.is_main,true);
  const retry=await register(product,first);
  assert.equal(retry.image_id,initial.image_id);assert.equal(retry.created,false);
  await deny(register(product,first,1),'Image already registered with different metadata');
  log('validated image, primary selection and identical retry');
  await db.exec('RESET ROLE');
  await db.query("UPDATE storage.objects SET version='v2' WHERE name=$1",[first]);
  await session(vendor);
  await deny(register(product,first),'Trusted image validation required','42501');
  await receipt(first);
  await session(vendor);
  assert.equal((await register(product,first)).image_id,initial.image_id);
  log('changed object invalidates receipt; fresh trusted receipt restores retry');
  for(let i=0;i<9;i++) {
    const f=path(20+i);await object(f);await receipt(f);await session(vendor);
    const result=await register(product,f,i+1);assert.equal(result.created,true);assert.equal(result.is_main,false);
  }
  await object(second);await receipt(second);await session(vendor);
  await deny(register(product,second),'Maximum 10 registered images per product');
  await db.exec('RESET ROLE');
  assert.equal(await scalar('SELECT count(*)::int r FROM public.product_images'),10);
  assert.equal(await scalar('SELECT count(*)::int r FROM public.product_images WHERE is_main'),1);
  log('ten-image limit and single primary');
  await db.exec(rollback);
  await session(vendor);
  await deny(scalar('SELECT public.cp_trusted_product_image($1) r',[first]),null,'42501');
  log('complete rollback and verification in isolated database');
  await db.exec('RESET ROLE');
  await db.exec(migration);
  log('forward migration reapplies after isolated rollback');
  console.log('PM-10B.2: ALL ISOLATED MEDIA REGISTRATION TESTS PASSED');
} finally { await db.close(); }
