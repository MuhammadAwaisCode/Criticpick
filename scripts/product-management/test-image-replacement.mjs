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

  await db.exec(
    'ALTER TABLE public.product_images ADD COLUMN image_url text;'+
    'ALTER TABLE public.product_images ADD COLUMN alt_text text;'+
    'ALTER TABLE cp_product_media.reservations ADD COLUMN vendor_id uuid;'+
    'ALTER TABLE cp_product_media.reservations ADD COLUMN reserved_at timestamptz;'+
    'CREATE TABLE public.test_trusted_images(path text PRIMARY KEY);'
  );

  // Simplified isolated trust and object-existence fixtures.

  await db.exec(
    "CREATE OR REPLACE FUNCTION public.cp_trusted_product_image(p_path text) "+
    "RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ "+
    "SELECT EXISTS(SELECT 1 FROM public.test_trusted_images "+
    "WHERE path=p_path) $$;"+

    "CREATE FUNCTION public.cp_draft_image_object_exists(p_path text) "+
    "RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ "+
    "SELECT EXISTS(SELECT 1 FROM storage.objects "+
    "WHERE bucket_id='product-image-drafts' AND name=p_path) $$;"
  );

  await db.exec(await read('15-image-replacement'));

  console.log('PASS: Migration 15 installed');

  const uploadId='70000000-0000-4000-8000-000000000001';
  const otherUpload='70000000-0000-4000-8000-000000000002';

  const replacementPath=
    vendor+'/'+product+'/'+uploadId+'.webp';

  async function reserve(id=imageA,upload=uploadId){
    const {rows}=await db.query(
      'SELECT public.cp_reserve_image_replacement($1,$2,$3) AS result',
      [product,id,upload]
    );

    return rows[0].result;
  }

  async function complete(id=imageA,upload=uploadId){
    const {rows}=await db.query(
      'SELECT public.cp_complete_image_replacement($1,$2,$3) AS result',
      [product,id,upload]
    );

    return rows[0].result;
  }

  // Populate ten registered images in the isolated fixture.

  for(let i=2;i<10;i++){
    const id='80000000-0000-4000-8000-'+
      String(i).padStart(12,'0');

    await db.query(
      'INSERT INTO public.product_images '+
      '(id,product_id,storage_bucket,storage_path,sort_order,is_main) '+
      'VALUES($1,$2,$3,$4,$5,false)',
      [id,product,'product-image-drafts',
       vendor+'/'+product+'/'+id+'.webp',i]
    );
  }

  await actor(vendor);

  assert.equal(await reserve(),replacementPath);
  assert.equal(await reserve(),replacementPath);

  console.log('PASS: Reservation at maximum ten images and safe retry');

  await assert.rejects(
    reserve(imageB,otherUpload),
    /Another replacement is pending/
  );

  console.log('PASS: Parallel pending replacement blocked');

  await assert.rejects(
    complete(),
    /Validated replacement required/
  );

  await db.exec('RESET ROLE;');

  assert.equal(
    (await db.query(
      'SELECT id FROM public.product_images WHERE id=$1',
      [imageA]
    )).rows.length,
    1
  );

  console.log('PASS: Old image preserved on failed replacement');

  await db.query(
    'INSERT INTO storage.objects VALUES($1,$2)',
    ['product-image-drafts',replacementPath]
  );

  await db.query(
    'INSERT INTO public.test_trusted_images VALUES($1)',
    [replacementPath]
  );

  await assert.rejects(
    db.query(
      'INSERT INTO public.product_images '+
      '(id,product_id,storage_bucket,storage_path,sort_order,is_main) '+
      'VALUES(gen_random_uuid(),$1,$2,$3,9,false)',
      [product,'product-image-drafts',replacementPath]
    ),
    /Atomic replacement required/
  );

  console.log('PASS: Ordinary registration bypass blocked');

  await actor(other);

  await assert.rejects(
    reserve(),
    /Editable product required/
  );

  await assert.rejects(
    complete(),
    /Editable product required/
  );

  console.log('PASS: Cross-vendor replacement blocked');

  await actor(vendor);

  const result=await complete();

  assert.equal(result.product_id,product);
  assert.equal(result.old_image_id,imageA);
  assert.equal(result.storage_path,replacementPath);
  assert.equal(result.is_main,true);
  assert.equal(result.sort_order,0);
  assert.equal(result.replayed,false);

  const repeated=await complete();

  assert.equal(repeated.image_id,result.image_id);
  assert.equal(repeated.replayed,true);

  console.log('PASS: Atomic replacement and idempotent completion');

  await db.exec('RESET ROLE;');

  const images=await db.query(
    'SELECT id,is_main,sort_order,storage_path '+
    'FROM public.product_images ORDER BY sort_order'
  );

  assert.equal(images.rows.length,10);
  assert.equal(images.rows[0].id,result.image_id);
  assert.equal(images.rows[0].is_main,true);
  assert.equal(images.rows[0].storage_path,replacementPath);

  assert.equal(
    images.rows.filter(row=>row.is_main).length,
    1
  );

  assert(!images.rows.some(row=>row.id===imageA));

  console.log('PASS: Image limit, order and primary preserved');

  const retired=await db.query(
    'SELECT * FROM cp_product_media.retired_images WHERE image_id=$1',
    [imageA]
  );

  assert.equal(retired.rows.length,1);
  assert.equal(retired.rows[0].storage_path,pathA);
  assert.equal(retired.rows[0].cleaned_at,null);

  console.log('PASS: Old image entered cleanup queue');

  await db.exec('SET ROLE anon;');

  await assert.rejects(
    reserve(),
    /permission denied/
  );

  await db.exec('RESET ROLE;');

  console.log('PASS: Anonymous replacement blocked');

  await assert.rejects(
    db.exec(await rollback('15-image-replacement')),
    /Unsafe rollback blocked/
  );

  await db.exec('ROLLBACK;');

  console.log('PASS: Replacement history protected');

  // Isolated fixtures only.

  await db.exec(
    'DELETE FROM cp_product_media.replacements'
  );

  await db.exec(await rollback('15-image-replacement'));
  await db.exec(await read('15-image-replacement'));

  console.log('PASS: Empty-history rollback and reapplication');

  console.log('ALL IMAGE REPLACEMENT TESTS PASSED');

} finally {
  await db.close();
}
