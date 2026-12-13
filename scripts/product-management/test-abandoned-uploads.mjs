import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const { PGlite } = await import(
  pathToFileURL(process.argv[2]).href
);

const db = await PGlite.create();

const base = 'scripts/product-management';

const files = {
  order: '09-product-image-ordering',
  details: '10-product-engine-details'
};

const read = name => readFile(
  `${base}/${name}.sql`, 'utf8'
);

const rollback = name => readFile(
  `${base}/rollback/${name}.rollback.sql`, 'utf8'
);

const vendor = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const product = '20000000-0000-4000-8000-000000000001';
const imageA = '30000000-0000-4000-8000-000000000001';
const imageB = '30000000-0000-4000-8000-000000000002';

const scalar = async sql =>
  (await db.query(sql)).rows[0].result;

const actor = async id => {
  await db.exec('RESET ROLE;');
  await db.query(
    "SELECT set_config('test.actor',$1,false)",
    [id]
  );
  await db.exec('SET ROLE authenticated;');
};

const order = (expected, next) => `
  SELECT public.cp_reorder_draft_images(
    '${product}',
    ARRAY[${expected.map(id => `'${id}'`).join(',')}]::uuid[],
    ARRAY[${next.map(id => `'${id}'`).join(',')}]::uuid[]
  ) AS result
`;

const save = (
  revision,
  comparePrice = '1500',
  tags = "ARRAY['Beauty','Skin Care']",
  unit = "'kg'"
) => `
  SELECT public.cp_save_product_details(
    '${product}',
    ${revision},
    ${comparePrice},
    ${tags},
    'product, skincare',
    true,
    0.5000,
    ${unit},
    10.500,
    5.000,
    8.000
  ) AS result
`;

const load = `
  SELECT public.cp_get_product_details(
    '${product}'
  ) AS result
`;

try {
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN;
    CREATE ROLE authenticator NOLOGIN;
    CREATE ROLE cp_product_media_writer NOLOGIN;

    CREATE SCHEMA auth;
    CREATE SCHEMA cp_product_media;

    CREATE FUNCTION auth.uid()
    RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(
        current_setting('test.actor',true),''
      )::uuid
    $$;

    CREATE FUNCTION auth.jwt()
    RETURNS jsonb LANGUAGE sql STABLE AS $$
      SELECT jsonb_build_object(
        'role',
        CASE WHEN auth.uid() IS NOT NULL
          THEN 'authenticated'
          ELSE 'anon'
        END
      )
    $$;

    CREATE TABLE public.test_vendors (
      id uuid PRIMARY KEY,
      active boolean NOT NULL
    );

    CREATE TABLE public.products (
      id uuid PRIMARY KEY,
      vendor_id uuid NOT NULL,
      currency text NOT NULL,
      price numeric NOT NULL,
      is_approved boolean NOT NULL
    );

    CREATE TABLE public.product_images (
      id uuid PRIMARY KEY,
      product_id uuid REFERENCES public.products(id),
      storage_bucket text,
      storage_path text,
      sort_order integer CHECK(sort_order >= 0),
      is_main boolean NOT NULL,
      trusted boolean NOT NULL DEFAULT true,
      UNIQUE(product_id,sort_order)
    );

    CREATE TABLE cp_product_media.reservations (
      path text PRIMARY KEY,
      product_id uuid NOT NULL,
      expires_at timestamptz NOT NULL
    );

    CREATE FUNCTION public.cp_catalog_vendor_access(p_id uuid)
    RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT auth.uid() = p_id AND EXISTS (
        SELECT 1 FROM public.test_vendors
        WHERE id = p_id AND active
      )
    $$;

    CREATE FUNCTION public.cp_draft_image_path_allowed(p_path text)
    RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT split_part(p_path,'/',1) = auth.uid()::text
    $$;

    CREATE FUNCTION public.cp_trusted_product_image(p_path text)
    RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT EXISTS (
        SELECT 1 FROM public.product_images
        WHERE storage_path = p_path AND trusted
      )
    $$;

    INSERT INTO public.test_vendors VALUES
      ('${vendor}',true),
      ('${other}',true);

    INSERT INTO public.products VALUES
      ('${product}','${vendor}','PKR',1000,false);

    INSERT INTO public.product_images VALUES
      (
        '${imageA}','${product}',
        'product-image-drafts',
        '${vendor}/${product}/${imageA}.webp',
        0,true,true
      ),
      (
        '${imageB}','${product}',
        'product-image-drafts',
        '${vendor}/${product}/${imageB}.webp',
        1,false,true
      );
  `);


  const pathA=vendor+'/'+product+'/'+imageA+'.webp';
  const pathB=vendor+'/'+product+'/'+imageB+'.webp';

  await db.exec(
    'CREATE SCHEMA storage;'+
    'CREATE TABLE storage.objects ('+
      'bucket_id text NOT NULL,'+
      'name text NOT NULL,'+
      'PRIMARY KEY(bucket_id,name)'+
    ');'+
    'ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;'+
    'GRANT USAGE ON SCHEMA storage TO authenticated,cp_product_media_writer;'+
    'GRANT SELECT,INSERT ON storage.objects TO authenticated,cp_product_media_writer;'+
    'CREATE POLICY fixture_read ON storage.objects FOR SELECT '+
      'TO authenticated,cp_product_media_writer USING(true);'+
    'CREATE POLICY fixture_insert ON storage.objects FOR INSERT '+
      'TO authenticated,cp_product_media_writer WITH CHECK(true);'
  );

  await db.query(
    'INSERT INTO storage.objects VALUES ($1,$2),($1,$3)',
    ['product-image-drafts',pathA,pathB]
  );


  await db.exec(await read('13-media-retirement'));

  const writer='60000000-0000-4000-8000-000000000001';

  const wrongWriter='60000000-0000-4000-8000-000000000002';

  await db.exec(
    'ALTER TABLE storage.objects '+
      'ADD COLUMN archived_at timestamptz;'+
    'ALTER TABLE storage.objects '+
      'ADD COLUMN is_delete_marker boolean NOT NULL DEFAULT false;'
  );

  await db.exec(
    'CREATE TABLE auth.users ('+
      'id uuid PRIMARY KEY,'+
      'role text NOT NULL,'+
      'email_confirmed_at timestamptz'+
    ');'+

    'CREATE TABLE cp_product_media.writer_binding ('+
      'singleton boolean PRIMARY KEY,'+
      'writer_id uuid NOT NULL'+
    ');'
  );

  await db.query(
    'INSERT INTO auth.users VALUES ($1,$2,now()),($3,$2,now())',
    [writer,'cp_product_media_writer',wrongWriter]
  );

  await db.query(
    'INSERT INTO cp_product_media.writer_binding VALUES (true,$1)',
    [writer]
  );

  await db.exec(
    "CREATE OR REPLACE FUNCTION auth.jwt() "+
    "RETURNS jsonb LANGUAGE sql STABLE AS $$ "+
    "SELECT jsonb_build_object('role',"+
      "COALESCE(nullif(current_setting('test.jwt_role',true),''),"+
      "'authenticated')) $$;"
  );

  // Simplified fixture for the existing writer reservation helper.

  await db.exec(
    "CREATE FUNCTION public.cp_media_writer_path_allowed(p_path text) "+
    "RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER "+
    "SET search_path TO 'pg_catalog','pg_temp' AS $$ "+
    "SELECT auth.jwt()->>'role'='cp_product_media_writer' "+
    "AND EXISTS ("+
      "SELECT 1 FROM cp_product_media.writer_binding b "+
      "JOIN auth.users u ON u.id=b.writer_id "+
      "WHERE b.singleton AND b.writer_id=auth.uid() "+
      "AND u.role='cp_product_media_writer' "+
      "AND u.email_confirmed_at IS NOT NULL"+
    ") AND EXISTS ("+
      "SELECT 1 FROM cp_product_media.reservations r "+
      "WHERE r.path=p_path AND r.expires_at>now()"+
    ") $$;"
  );

  await db.exec(
    'CREATE POLICY cp_product_media_writer_fence '+
    'ON storage.objects AS RESTRICTIVE '+
    'FOR ALL TO cp_product_media_writer '+
    "USING(bucket_id='product-image-drafts' "+
    'AND public.cp_media_writer_path_allowed(name)) '+
    "WITH CHECK(bucket_id='product-image-drafts' "+
    'AND public.cp_media_writer_path_allowed(name));'+

    'CREATE POLICY cp_product_media_writer_no_delete '+
    'ON storage.objects AS RESTRICTIVE '+
    'FOR DELETE TO cp_product_media_writer USING(false);'+

    'CREATE POLICY cp_product_media_writer_no_update '+
    'ON storage.objects AS RESTRICTIVE '+
    'FOR UPDATE TO cp_product_media_writer '+
    'USING(false) WITH CHECK(false);'
  );

  // Fixtures only: keep image B active and reserved.

  await db.query(
    'INSERT INTO cp_product_media.reservations '+
    '(path,product_id,expires_at) '+
    "VALUES ($1,$2,now()+interval '1 hour')",
    [pathB,product]
  );

  await db.query(
    'INSERT INTO storage.objects(bucket_id,name) VALUES ($1,$2)',
    ['vendor-docs','unrelated-private-document']
  );

  await db.exec(await read('14-media-cleanup-access'));

  console.log('PASS: Migration 14 installed');

  async function identity(id,role){
    await db.exec('RESET ROLE;');

    await db.query(
      "SELECT set_config('test.actor',$1,false)",
      [id]
    );

    await db.query(
      "SELECT set_config('test.jwt_role',$1,false)",
      [role]
    );

    await db.exec('SET ROLE '+role+';');
  }

  async function asWriter(){
    await identity(writer,'cp_product_media_writer');
  }

  async function allowed(path){
    const {rows}=await db.query(
      'SELECT public.cp_media_cleanup_allowed($1) AS result',
      [path]
    );

    return rows[0].result;
  }

  async function batch(){
    return scalar(
      'SELECT public.cp_media_cleanup_batch() AS result'
    );
  }

  async function confirm(path){
    const {rows}=await db.query(
      'SELECT public.cp_media_cleanup_confirm($1) AS result',
      [path]
    );

    return rows[0].result;
  }

  // These DELETE statements simulate Storage metadata operations
  // inside PGlite ONLY. Never execute against real Storage.

  async function removeFixture(bucket,path){
    const result=await db.query(
      'DELETE FROM storage.objects '+
      'WHERE bucket_id=$1 AND name=$2 RETURNING name',
      [bucket,path]
    );

    return result.rows.length;
  }


  await db.exec(await read('16-abandoned-upload-cleanup'));

  console.log('PASS: Migration 16 installed');

  const orphanId='90000000-0000-4000-8000-000000000001';
  const activeId='90000000-0000-4000-8000-000000000002';

  const orphanPath=vendor+'/'+product+'/'+orphanId+'.webp';
  const activePath=vendor+'/'+product+'/'+activeId+'.webp';

  await db.query(
    'INSERT INTO cp_product_media.reservations '+
    '(path,product_id,expires_at) VALUES '+
    "($1,$3,now()-interval '3 hours'),"+
    "($2,$3,now()+interval '1 hour'),"+
    "($4,$3,now()-interval '3 hours')",
    [orphanPath,activePath,product,pathA]
  );

  await db.query(
    'INSERT INTO storage.objects(bucket_id,name) VALUES($1,$2),($1,$3)',
    ['product-image-drafts',orphanPath,activePath]
  );

  async function reconcile(){
    return Number(await scalar(
      'SELECT public.cp_retire_expired_uploads() AS result'
    ));
  }

  await identity(wrongWriter,'cp_product_media_writer');

  await assert.rejects(
    reconcile(),
    /Cleanup worker required/
  );

  console.log('PASS: Unauthorized writer blocked');

  await asWriter();

  assert.equal(await reconcile(),1);
  assert.equal(await reconcile(),0);

  console.log('PASS: Expired orphan retired exactly once');

  await db.exec('RESET ROLE;');

  const queued=await db.query(
    'SELECT storage_path,reason,image_id '+
    'FROM cp_product_media.retired_images'
  );

  assert.equal(queued.rows.length,1);
  assert.equal(queued.rows[0].storage_path,orphanPath);
  assert.equal(queued.rows[0].reason,'expired_upload');
  assert.equal(queued.rows[0].image_id,null);

  console.log('PASS: Active uploads and registered images preserved');

  await asWriter();

  assert.equal(await allowed(orphanPath),false);

  console.log('PASS: Cleanup grace period enforced');

  await db.exec('RESET ROLE;');

  await assert.rejects(
    db.query(
      'INSERT INTO public.product_images '+
      '(id,product_id,storage_bucket,storage_path,sort_order,is_main) '+
      'VALUES(gen_random_uuid(),$1,$2,$3,9,false)',
      [product,'product-image-drafts',orphanPath]
    ),
    /Retired image cannot be registered/
  );

  console.log('PASS: Abandoned image reattachment blocked');

  await db.exec('SET ROLE authenticated;');

  await assert.rejects(
    reconcile(),
    /permission denied/
  );

  await db.exec('RESET ROLE;');

  console.log('PASS: Vendor reconciliation access blocked');

  await assert.rejects(
    db.exec(await rollback('16-abandoned-upload-cleanup')),
    /Unsafe rollback blocked/
  );

  await db.exec('ROLLBACK;');

  console.log('PASS: Retirement history protected');

  // Isolated test database only.

  await db.exec(
    "DELETE FROM cp_product_media.retired_images "+
    "WHERE reason='expired_upload'"
  );

  await db.exec(await rollback('16-abandoned-upload-cleanup'));
  await db.exec(await read('16-abandoned-upload-cleanup'));

  console.log('PASS: Rollback and reapplication');

  console.log('ALL ABANDONED UPLOAD TESTS PASSED');

} finally {
  await db.close();
}
