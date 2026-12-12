import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const {PGlite}=await import(pathToFileURL(process.argv[2]));
const db=await PGlite.create();
const vendor='90000000-0000-0000-0000-000000000001',product='90000000-0000-0000-0000-000000000002',
 admin='90000000-0000-0000-0000-000000000003',other='90000000-0000-0000-0000-000000000004';
async function scalar(sql,args=[]){return (await db.query(sql,args)).rows[0].r;}
async function session(id,role='authenticated'){
 await db.exec('RESET ROLE');
 await db.query("SELECT set_config('test.actor',$1,false)",[id||'']);
 await db.exec('SET ROLE '+role);
}
const catalogue=()=>scalar("SELECT public.cp_regional_catalogue_v1('GB') r");
const submit=revision=>scalar("SELECT public.cp_submit_listing_v1($1,'GB',$2) r",[product,revision]);
const decide=(id,state,note=null)=>scalar('SELECT public.cp_decide_listing_v1($1,$2,$3) r',[id,state,note]);
try{
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE authenticator; CREATE ROLE criticpick_vendor_executor;
 CREATE SCHEMA criticpick_private; CREATE SCHEMA cp_market; GRANT USAGE ON SCHEMA criticpick_private,cp_market TO criticpick_vendor_executor;
 CREATE FUNCTION criticpick_private.session_uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.actor',true),'')::uuid $$;
 CREATE FUNCTION public.is_superadmin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT criticpick_private.session_uid()='${admin}'::uuid $$;
 CREATE FUNCTION public.cp_catalog_vendor_access(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT $1='${vendor}'::uuid AND ($1=criticpick_private.session_uid() OR public.is_superadmin()) $$;
 CREATE TABLE vendors(id uuid PRIMARY KEY,user_id uuid,store_slug text,store_name text,is_approved boolean,account_status text); ALTER TABLE vendors ENABLE ROW LEVEL SECURITY; CREATE TABLE products(id uuid PRIMARY KEY,vendor_id uuid,currency text,is_approved boolean,UNIQUE(id,vendor_id));
 ALTER TABLE products ENABLE ROW LEVEL SECURITY;
 CREATE TABLE cp_market.markets(code text PRIMARY KEY,currency text);
 CREATE TABLE cp_market.vendor_access(vendor_id uuid,market_code text,state text,updated_at timestamptz DEFAULT now());
 GRANT SELECT ON cp_market.vendor_access,cp_market.markets TO criticpick_vendor_executor;
 ALTER TABLE cp_market.markets ENABLE ROW LEVEL SECURITY; CREATE POLICY market_read ON cp_market.markets FOR SELECT TO criticpick_vendor_executor USING(true);
 ALTER TABLE cp_market.vendor_access ENABLE ROW LEVEL SECURITY; CREATE POLICY vendor_access ON cp_market.vendor_access FOR SELECT TO criticpick_vendor_executor USING(vendor_id=criticpick_private.session_uid() OR public.is_superadmin());
 CREATE FUNCTION public.cp_public_storefront(p_product_id uuid,p_after uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name','Test product','description','Description','currency',currency,'price','12.00','in_stock',true,'image_ids',jsonb_build_array(id))),'[]') FROM public.products WHERE id=p_product_id AND is_approved $$;`);
 await db.query("INSERT INTO vendors VALUES($1,$1,'test-vendor','Test vendor',true,'active'),($2,$2,'other-vendor','Other vendor',true,'active')",[vendor,other]);
 await db.query("INSERT INTO products VALUES($1,$2,'PKR',true)",[product,vendor]);
 await db.exec("INSERT INTO cp_market.markets VALUES('GB','GBP')");
 await db.query("INSERT INTO cp_market.vendor_access(vendor_id,market_code,state) VALUES($1,'GB','approved')",[vendor]);
 for(const file of ['01-private-market-drafts.sql','02-publication.sql','03-public-vendor-store.sql'])await db.exec(await readFile('scripts/regional-listings/'+file,'utf8'));
 await session(vendor);
 const save=rev=>scalar("SELECT public.cp_save_regional_draft_v1($1,'GB',$2,'9.95',true) r",[product,rev]);
 await save(0);const first=await submit(1);assert.equal((await submit(1)).id,first.id);
 await assert.rejects(decide(first.id,'published'));
 await session(other);await assert.rejects(submit(1));await assert.rejects(decide(first.id,'withdrawn'));
 await session(null,'anon');assert.deepEqual(await catalogue(),[]);await assert.rejects(submit(1));
 const domestic=await scalar("SELECT public.cp_public_vendor_store_v1('test-vendor') r");assert.equal(domestic.products[0].price,'12.00');
 assert.equal(await scalar("SELECT public.cp_public_vendor_store_v1('missing') r"),null);
 await session(admin);assert.equal((await scalar('SELECT public.cp_listing_reviews_v1() r'))[0].id,first.id);
 await assert.rejects(decide(first.id,'rejected',''));await decide(first.id,'rejected','Confirm price');
 await session(vendor);await save(1);const second=await submit(2);
 await session(admin);await decide(second.id,'published');
 await session(null,'anon');const page=await catalogue();assert.equal(page.length,1);assert.equal(page[0].price,'9.95');assert.equal(page[0].store_slug,'test-vendor');
 assert.deepEqual(await scalar("SELECT public.cp_regional_catalogue_v1('GB',null,null,'another-vendor') r"),[]);
 assert.deepEqual(await scalar("SELECT public.cp_regional_catalogue_v1('US') r"),[]);
 await assert.rejects(db.query('SELECT * FROM cp_market.listing_reviews'));
 await db.exec('RESET ROLE; UPDATE products SET is_approved=false');await session(null,'anon');assert.deepEqual(await catalogue(),[]);
 await db.exec("RESET ROLE; UPDATE products SET is_approved=true; UPDATE cp_market.vendor_access SET updated_at=clock_timestamp(),state='suspended'");
 await session(null,'anon');assert.deepEqual(await catalogue(),[]);
 await db.exec("RESET ROLE; UPDATE cp_market.vendor_access SET updated_at=clock_timestamp(),state='approved'");
 await session(null,'anon');assert.deepEqual(await catalogue(),[]);
 await session(vendor);const renewed=await submit(2);await session(admin);await decide(renewed.id,'published');
 await session(vendor);await save(2);assert.deepEqual(await catalogue(),[]);const third=await submit(3);
 await session(admin);await decide(third.id,'published');await decide(third.id,'withdrawn');
 assert.deepEqual(await catalogue(),[]);
  await db.exec('RESET ROLE');
  await assert.rejects(db.query("INSERT INTO cp_market.product_drafts VALUES($1,$2,'GB',5,true,1)",[product,other]), e=>e.code==='23503');
  await assert.rejects(db.query("UPDATE public.products SET vendor_id=$1 WHERE id=$2",[other,product]), e=>e.code==='23503');
 console.log('Regional PostgreSQL workflow passed: draft, submit, retry, rejection, review, publication, isolation, canonical withdrawal, market suspension/restoration, editing and withdrawal.');
}catch(e){console.error(e.message,e.where||'');process.exitCode=1;}finally{await db.close();}
