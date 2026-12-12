import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.argv[2]));
const db=await PGlite.create();
const a='70000000-0000-0000-0000-000000000001',b='70000000-0000-0000-0000-000000000002';
try{
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE authenticator; CREATE ROLE criticpick_vendor_executor;
 CREATE SCHEMA criticpick_private; CREATE SCHEMA cp_market; GRANT USAGE ON SCHEMA criticpick_private,cp_market TO criticpick_vendor_executor;
 CREATE FUNCTION criticpick_private.session_uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('test.actor')::uuid $$;
 CREATE FUNCTION public.cp_catalog_vendor_access(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT $1=criticpick_private.session_uid() $$;
 CREATE TABLE vendors(id uuid PRIMARY KEY);`);
 await db.query('INSERT INTO vendors VALUES($1),($2)',[a,b]);
 await db.exec(await readFile('scripts/tax-registration/01-private-registration-drafts.sql','utf8'));
 await db.exec('SET ROLE authenticated');
 const actor=id=>db.query("SELECT set_config('test.actor',$1,false)",[id]);
 const save=async(c,n,r)=>(await db.query('SELECT public.cp_save_tax_draft_v1($1,$2,$3) AS result',[c,n,r])).rows[0].result;
 await actor(a);assert.equal((await save('DE','TEST-123',0)).drafts[0].revision,1);
 await assert.rejects(save('DE','TEST-999',0));await assert.rejects(save('EU','TEST-999',0));
 assert.equal((await save('DE','TEST-456',1)).drafts[0].registration_number,'TEST-456');
 await actor(b);assert.deepEqual((await db.query('SELECT public.cp_tax_drafts_v1() AS r')).rows[0].r.drafts,[]);
 await assert.rejects(db.query('SELECT * FROM cp_market.tax_registration_drafts'));
 await db.exec('RESET ROLE');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM cp_market.tax_registration_drafts')).rows[0].n,2);
 console.log('Embedded PostgreSQL tax draft migration, isolation, append-only revisions, jurisdiction and stale-write checks passed.');
} finally {await db.close();}
