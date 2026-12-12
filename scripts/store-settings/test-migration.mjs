import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.argv[2]));
const db=await PGlite.create();
const owner='70000000-0000-0000-0000-000000000001';
try{
 await db.exec(`CREATE ROLE authenticated;CREATE ROLE anon;CREATE ROLE service_role;CREATE ROLE authenticator;CREATE ROLE criticpick_vendor_executor;CREATE ROLE cp_listing_reader;
 CREATE SCHEMA criticpick_private;CREATE SCHEMA cp_market;
 GRANT USAGE ON SCHEMA criticpick_private,cp_market TO criticpick_vendor_executor,cp_listing_reader;
 CREATE FUNCTION criticpick_private.session_uid() RETURNS uuid LANGUAGE sql AS $$SELECT current_setting('test.actor',true)::uuid$$;
 CREATE TABLE vendors(id uuid PRIMARY KEY,user_id uuid,store_slug text,is_approved boolean,account_status text);
 CREATE FUNCTION cp_catalog_vendor_access(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT $1='${owner}'::uuid $$;
 GRANT SELECT ON vendors TO cp_listing_reader;
 CREATE TABLE fixture(data jsonb);INSERT INTO fixture VALUES('{"revision":0}');
 CREATE FUNCTION cp_vendor_store_settings_v2() RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$ SELECT data FROM public.fixture $$;
 CREATE FUNCTION cp_vendor_save_store_settings_v2(p_revision integer,p_display_name text,p_tagline text,p_description text,p_support_email text,p_support_phone text,p_preferences jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ UPDATE public.fixture SET data=jsonb_build_object('revision',p_revision+1,'display_name',p_display_name,'preferences',p_preferences,'support_email',p_support_email) $$;`);
 await db.query("INSERT INTO vendors VALUES($1,$1,'old',true,'active')",[owner]);
 await db.exec(await readFile('scripts/store-settings/01-publication.sql','utf8'));
 await db.exec('SET ROLE authenticated');
 const save=()=>db.query("SELECT cp_store_save_v3(0,'Shop','','','private@example.test','','{\"primaryColor\":\"#123456\"}','shop','Biography',false)");
 await assert.rejects(save());
 await db.query("SELECT set_config('test.actor',$1,false)",[owner]);await save();await assert.rejects(save());
 assert.equal((await db.query('SELECT cp_store_editor_v3() r')).rows[0].r.slug,'shop');
 await db.exec('SET ROLE anon');await assert.rejects(save());
 const view=(await db.query("SELECT cp_store_appearance_v1('shop') r")).rows[0].r;
 assert.deepEqual(view.support,{});assert.equal(view.primaryColor,'#123456');
 console.log('Store fixture passed');
}catch(e){console.error(e.message,e.where);process.exitCode=1;}finally{await db.close();}
