import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.argv[2]));
const db=await PGlite.create();
const vendor='70000000-0000-0000-0000-000000000001',admin='70000000-0000-0000-0000-000000000002',other='70000000-0000-0000-0000-000000000003',digest='a'.repeat(64);
async function scalar(sql,args=[]){return (await db.query(sql,args)).rows[0].r;}
async function session(id,role='authenticated'){await db.exec('RESET ROLE');await db.query("SELECT set_config('test.actor',$1,false)",[id||'']);await db.exec('SET ROLE '+role);}
const reserve=revision=>scalar("SELECT public.cp_tax_reserve_v1('GB',$1,$2,'application/pdf',1234) r",[revision,digest]);
const submit=id=>scalar('SELECT public.cp_tax_submit_v1($1) r',[id]);

const confirm=(id,sha=digest)=>scalar(
 "SELECT public.cp_tax_confirm_scan_v1($1,$2,'application/pdf',1234) r",
 [id,sha]
);
const decide=(id,state,reason=null)=>scalar('SELECT public.cp_tax_decide_v1($1,$2,$3,$4) r',[id,digest,state,reason]);
const save=(number,revision)=>scalar("SELECT public.cp_save_tax_draft_v1('GB',$1,$2) r",[number,revision]);
const upload=path=>db.query("INSERT INTO storage.objects VALUES('vendor-tax-evidence',$1)",[path]);
try{
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE authenticator; CREATE ROLE criticpick_vendor_executor;
 CREATE SCHEMA criticpick_private; CREATE SCHEMA cp_market; GRANT USAGE ON SCHEMA criticpick_private,cp_market TO criticpick_vendor_executor;
 CREATE FUNCTION criticpick_private.session_uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.actor',true),'')::uuid $$;
 CREATE FUNCTION public.is_superadmin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT criticpick_private.session_uid()='${admin}'::uuid $$;
 CREATE FUNCTION public.cp_catalog_vendor_access(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT $1='${vendor}'::uuid AND ($1=criticpick_private.session_uid() OR public.is_superadmin()) $$;
 CREATE TABLE vendors(id uuid PRIMARY KEY); CREATE SCHEMA storage; GRANT USAGE ON SCHEMA storage TO authenticated,anon;
 CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 CREATE TABLE storage.objects(bucket_id text,name text,PRIMARY KEY(bucket_id,name)); ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
 GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated,anon; CREATE POLICY existing_permissive ON storage.objects TO authenticated,anon USING(true) WITH CHECK(true);`);
 await db.query('INSERT INTO vendors VALUES($1)',[vendor]);
 for(const f of ['01-private-registration-drafts.sql','02-evidence-review.sql'])await db.exec(await readFile('scripts/tax-registration/'+f,'utf8'));
 await session(vendor);await save('GB1',0);const first=await reserve(1);
 await assert.rejects(upload(first.path));await assert.rejects(submit(first.id));
 await session(null,'cp_tax_writer');await assert.rejects(upload('unreserved'));await upload(first.path);
 await session(vendor);
 await assert.rejects(submit(first.id));
 await assert.rejects(confirm(first.id));

 await session(null,'cp_tax_writer');
 assert.equal(await confirm(first.id,'b'.repeat(64)),false);
 assert.equal(await confirm(first.id),true);

 await session(vendor);assert.equal((await submit(first.id)).state,'submitted');assert.equal((await submit(first.id)).state,'submitted');
 assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length,0);
 await assert.rejects(decide(first.id,'verified'));await session(other);await assert.rejects(submit(first.id));
 await session(admin);assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length,1);
 assert.equal((await scalar('SELECT public.cp_tax_cases_v1(true) r'))[0].id,first.id);
 assert.equal((await decide(first.id,'rejected','Provide current certificate')).state,'rejected');
 await session(vendor);await save('GB2',1);const second=await reserve(2);
 await session(null,'cp_tax_writer');await upload(second.path);
 assert.equal(await confirm(second.id),true);
 await session(vendor);await submit(second.id);await session(admin);
 assert.equal((await decide(second.id,'verified')).state,'verified');
 await assert.rejects(decide(second.id,'rejected','Changed'));
 await session(null,'anon');assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length,0);
 console.log('Tax PostgreSQL workflow passed: reservation, immutable writer scope, submission retry, private access, independent rejection, resubmission and verification.');
}catch(e){console.error(e.message,e.where||'');process.exitCode=1;}finally{await db.close();}
