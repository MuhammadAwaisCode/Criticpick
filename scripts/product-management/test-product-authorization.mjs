// PM-10A.5: isolated, synthetic PostgreSQL behavioral tests. Never connects to Supabase.
// Executes the actual changed function and policy statements, not production-specific guards.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

if (!process.argv[2]) throw new Error('Pass the local PGlite ESM entry path');
const { PGlite } = await import(pathToFileURL(resolve(process.argv[2])).href);
const db = await PGlite.create();
const uuid = n => `90000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [a,b,c,d,admin,unknown] = [1,2,3,4,5,6].map(uuid);
const [pa,pb,pc,pd,foreign,published] = [11,12,13,14,15,16].map(uuid);
const [ia,ib,ic,id,ix,ip] = [21,22,23,24,25,26].map(uuid);
const [aa,ab,ac,ad,ax,ap,bad1,bad2] = [31,32,33,34,35,36,37,38].map(uuid);
const token = 'a'.repeat(64);
const scalar = async (sql, params = []) => (await db.query(sql, params)).rows[0].r;
const source = name => readFile(new URL(name, import.meta.url), 'utf8');
function extract(sql, pattern, label) {
  const matches = [...sql.matchAll(pattern)];
  assert.equal(matches.length, 1, `Expected exactly one statement: ${label}`);
  return matches[0][0];
}
const fn = (sql, name) => extract(sql, new RegExp(`CREATE(?: OR REPLACE)? FUNCTION public\\.${name}\\([\\s\\S]*?\\$function\\$;`, 'g'), name);
const policy = (sql, name) => extract(sql, new RegExp(`ALTER POLICY ${name} ON public\\.[\\s\\S]*?;`, 'g'), name);
async function session(actor, role = 'authenticated', aal = 'aal1') {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({role, aal, ...(actor ? {sub:actor} : {})})]);
  await db.exec(role === 'anon' ? 'SET ROLE anon' : 'SET ROLE authenticated');
}
async function ids(table, expected) {
  const actual = (await db.query(`SELECT id FROM public.${table} ORDER BY id`)).rows.map(r => r.id);
  assert.deepEqual(actual, [...expected].sort(), `${table}: unexpected visible rows`);
}
async function denied(promise, code, message) {
  await assert.rejects(promise, e => e.code === code && (!message || e.message === message));
}
const publish = (product, value = token, decision = true) => scalar('SELECT public.set_product_publication($1,$2,$3) r',[product,decision,value]);
const passed = label => console.log(`PASS: ${label}`);

try {
  const m1 = await source('01-independent-product-approval.sql');
  const m2 = await source('02-vendor-email-confirmation.sql');
  const m3 = await source('03-product-ownership-rls.sql');
  const m4 = await source('04-inventory-ownership-rls.sql');
  // Dependency fixtures model the relevant contracts, not the entire deployed schema.
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE authenticator;
    CREATE ROLE criticpick_publication_executor NOLOGIN NOBYPASSRLS;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, criticpick_publication_executor;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
      SELECT COALESCE(NULLIF(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz);
    CREATE TABLE public.profiles(id uuid PRIMARY KEY,status text NOT NULL);
    CREATE TABLE public.roles(id int PRIMARY KEY,name text NOT NULL);
    CREATE TABLE public.user_roles(user_id uuid,role_id int);
    CREATE TABLE public.vendors(id uuid PRIMARY KEY,user_id uuid,is_approved boolean,account_status text);
    CREATE TABLE public.products(id uuid PRIMARY KEY,vendor_id uuid,currency text,is_approved boolean,in_stock boolean DEFAULT false,published_at timestamptz,published_by uuid);
    CREATE TABLE public.inventory(id uuid PRIMARY KEY,product_id uuid REFERENCES public.products(id));
    CREATE TABLE public.inventory_adjustments(id uuid PRIMARY KEY,product_id uuid REFERENCES public.products(id),vendor_id uuid);
    CREATE TABLE public.product_publication_events(product_id uuid,vendor_id uuid,actor_id uuid,action text,review_token text);
    CREATE FUNCTION public.is_superadmin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $$
      SELECT COALESCE(auth.jwt()->>'aal'='aal2',false)
        AND COALESCE(auth.jwt()->>'role'='authenticated',false)
        AND EXISTS(SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id=ur.role_id JOIN public.profiles p ON p.id=ur.user_id
          WHERE ur.user_id=auth.uid() AND r.name='superadmin' AND p.status='active') $$;
    CREATE FUNCTION public.cp_vendor_review_actor() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $$
      SELECT CASE WHEN public.is_superadmin() THEN auth.uid() END $$;
    -- Stub only: real media/stock readiness and token construction are outside this fixture.
    CREATE FUNCTION public.get_product_publication_readiness(uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
      SELECT jsonb_build_object('ready',true,'review_token',repeat('a',64)) $$;
    -- Stub only: real storefront visibility has additional publication requirements.
    CREATE FUNCTION public.cp_public_product_visible(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $$
      SELECT EXISTS(SELECT 1 FROM public.products WHERE id=$1 AND is_approved IS TRUE) $$;
    ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.inventory ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.inventory_adjustments ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON public.products TO anon,authenticated;
    GRANT SELECT ON public.inventory,public.inventory_adjustments TO authenticated;
    GRANT SELECT,UPDATE ON public.products TO criticpick_publication_executor;
    GRANT INSERT ON public.product_publication_events TO criticpick_publication_executor;
    CREATE POLICY fixture_publication_executor ON public.products FOR ALL TO criticpick_publication_executor USING(true) WITH CHECK(true);
    CREATE POLICY products_read_approved ON public.products FOR SELECT TO anon,authenticated USING(public.cp_public_product_visible(id));
    CREATE POLICY cp_vendor_own_products_read ON public.products FOR SELECT TO authenticated USING(false);
    CREATE POLICY cp_vendor_own_inventory_read ON public.inventory FOR SELECT TO authenticated USING(false);
    CREATE POLICY cp_vendor_own_adjustments_read ON public.inventory_adjustments FOR SELECT TO authenticated USING(false);
    INSERT INTO public.roles VALUES(1,'vendor'),(2,'superadmin');
  `);
  // Actual migration statements. Production OID/hash guards deliberately not executed here.
  await db.exec(fn(m2,'cp_catalog_vendor_access'));
  await db.exec('REVOKE ALL ON FUNCTION public.cp_catalog_vendor_access(uuid) FROM PUBLIC,anon,authenticated,service_role,authenticator');
  await db.exec(fn(m3,'cp_product_vendor_self_access'));
  await db.exec(extract(m3,/REVOKE ALL ON FUNCTION public\.cp_product_vendor_self_access\(\)[\s\S]*?;/g,'helper revoke'));
  await db.exec(extract(m3,/GRANT EXECUTE ON FUNCTION public\.cp_product_vendor_self_access\(\)[\s\S]*?;/g,'helper grant'));
  await db.exec(policy(m3,'cp_vendor_own_products_read'));
  await db.exec(policy(m4,'cp_vendor_own_inventory_read'));
  await db.exec(policy(m4,'cp_vendor_own_adjustments_read'));
  await db.exec(fn(m1,'set_product_publication'));
  await db.exec(`ALTER FUNCTION public.set_product_publication(uuid,boolean,text) OWNER TO criticpick_publication_executor;
    REVOKE ALL ON FUNCTION public.set_product_publication(uuid,boolean,text) FROM PUBLIC,anon,service_role;
    GRANT EXECUTE ON FUNCTION public.set_product_publication(uuid,boolean,text) TO authenticated;`);
  for (const actor of [a,b,c,d,admin]) {
    await db.query('INSERT INTO auth.users VALUES($1,CASE WHEN $2::boolean THEN now() ELSE NULL END)',[actor,actor!==c]);
    await db.query("INSERT INTO public.profiles VALUES($1,'active')",[actor]);
    if (actor!==admin) {
      await db.query('INSERT INTO public.vendors VALUES($1,$1,true,$2)',[actor,actor===d?'suspended':'active']);
      await db.query('INSERT INTO public.user_roles VALUES($1,1)',[actor]);
    }
  }
  await db.query('INSERT INTO public.user_roles VALUES($1,2),($2,2)',[a,admin]);
  for (const [product,vendor,currency,approved,stock,adjustment] of [
    [pa,a,'PKR',false,ia,aa],[pb,b,'PKR',false,ib,ab],[pc,c,'PKR',false,ic,ac],
    [pd,d,'PKR',false,id,ad],[foreign,a,'USD',false,ix,ax],[published,b,'PKR',true,ip,ap]
  ]) {
    await db.query('INSERT INTO public.products(id,vendor_id,currency,is_approved) VALUES($1,$2,$3,$4)',[product,vendor,currency,approved]);
    await db.query('INSERT INTO public.inventory VALUES($1,$2)',[stock,product]);
    await db.query('INSERT INTO public.inventory_adjustments VALUES($1,$2,$3)',[adjustment,product,vendor]);
  }
  await db.query('INSERT INTO public.inventory_adjustments VALUES($1,$2,$3),($4,$5,$6)',[bad1,pb,a,bad2,pa,b]);
  for (const [actor,products,inventory,adjustments] of [[a,[pa,published],[ia],[aa]],[b,[pb,published],[ib,ip],[ab,ap]]]) {
    await session(actor);
    assert.equal(await scalar('SELECT public.cp_product_vendor_self_access() r'),true);
    await ids('products',products); await ids('inventory',inventory); await ids('inventory_adjustments',adjustments);
  }
  passed('confirmed vendors: own PKR drafts, stock and adjustments only; public product still visible; both adjustment ownership checks');
  for (const [actor,label] of [[c,'unconfirmed email'],[d,'suspended vendor'],[unknown,'unknown identity'],[null,'missing identity']]) {
    await session(actor);
    assert.equal(await scalar('SELECT public.cp_product_vendor_self_access() r'),false);
    await ids('products',[published]); await ids('inventory',[]); await ids('inventory_adjustments',[]);
    passed(`${label}: private product, inventory and adjustment reads denied`);
  }
  await session(null,'anon');
  await ids('products',[published]);
  await denied(scalar('SELECT public.cp_product_vendor_self_access() r'),'42501');
  passed('anonymous private read and direct helper execution blocked');
  await session(a);
  await denied(scalar('SELECT public.cp_catalog_vendor_access($1) r',[b]),'42501');
  await denied(db.query('UPDATE public.inventory SET product_id=$1 WHERE id=$2',[pb,ia]),'42501');
  await denied(db.query('DELETE FROM public.inventory_adjustments WHERE id=$1',[aa]),'42501');
  await denied(publish(pa),'42501','Active superadmin with MFA required');
  passed('direct protected helper, direct writes and AAL1 publication denied');
  await session(a,'authenticated','aal2');
  await denied(publish(pa),'42501','Independent administrator required');
  passed('MFA administrator who owns the product cannot self-approve');
  await session(admin,'authenticated','aal2');
  await denied(publish(pb,'0'.repeat(64)),'40001','Product changed; administrator review required');
  await db.exec('RESET ROLE');
  assert.equal(await scalar('SELECT is_approved r FROM public.products WHERE id=$1',[pb]),false);
  assert.equal(await scalar('SELECT count(*)::int r FROM public.product_publication_events'),0);
  passed('stale review token rejected; no publication or event side effects from failed decisions');
  await session(admin,'authenticated','aal2');
  assert.equal((await publish(pb)).status,'published');
  await db.exec('RESET ROLE');
  assert.equal(await scalar('SELECT published_by r FROM public.products WHERE id=$1',[pb]),admin);
  assert.equal(await scalar('SELECT count(*)::int r FROM public.product_publication_events WHERE product_id=$1 AND actor_id=$2 AND action=\'published\'',[pb,admin]),1);
  await session(null,'anon'); await ids('products',[pb,published]);
  await session(admin,'authenticated','aal2');
  assert.equal((await publish(pb,null,false)).status,'withdrawn');
  await session(null,'anon'); await ids('products',[published]);
  await db.exec('RESET ROLE');
  assert.equal(await scalar('SELECT count(*)::int r FROM public.product_publication_events WHERE product_id=$1 AND actor_id=$2 AND action=\'withdrawn\'',[pb,admin]),1);
  passed('independent approval, audit event, public visibility and withdrawal in fixture');
  console.log('PM-10A.5: ALL ISOLATED PRODUCT AUTHORIZATION ASSERTIONS PASSED');
} finally {
  await db.close();
}
