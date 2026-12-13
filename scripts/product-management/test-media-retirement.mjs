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

  console.log('PASS: Migration 13 installed');

  assert.equal(
    await scalar(
      'SELECT count(*) AS result FROM cp_product_media.retired_images'
    ).then(Number),
    0
  );

  // Simulate existing authorized metadata removal.
  // This is an isolated fixture, not production data.

  await db.query(
    'DELETE FROM public.product_images WHERE id=$1',
    [imageA]
  );

  const queue=await db.query(
    'SELECT * FROM cp_product_media.retired_images'
  );

  assert.equal(queue.rows.length,1);
  assert.equal(queue.rows[0].storage_path,pathA);
  assert.equal(queue.rows[0].product_id,product);
  assert.equal(queue.rows[0].image_id,imageA);
  assert.equal(queue.rows[0].cleaned_at,null);

  console.log('PASS: Removed image recorded in cleanup queue');

  await assert.rejects(
    db.query(
      'INSERT INTO public.product_images VALUES ($1,$2,$3,$4,0,true,true)',
      [imageA,product,'product-image-drafts',pathA]
    ),
    /Retired image cannot be registered/
  );

  console.log('PASS: Retired image reattachment blocked');

  await assert.rejects(
    db.query(
      'UPDATE public.product_images SET storage_path=$1 WHERE id=$2',
      [pathA,imageB]
    ),
    /Private image identity cannot be changed/
  );

  console.log('PASS: Private image path substitution blocked');

  // Remove fixture Storage metadata only to test reinsertion.
  // NEVER use this operation against real Supabase Storage.

  await db.query(
    'DELETE FROM storage.objects WHERE name=$1',
    [pathA]
  );

  for(const role of [
    'authenticated',
    'cp_product_media_writer'
  ]){
    await db.exec('RESET ROLE; SET ROLE '+role+';');

    await assert.rejects(
      db.query(
        'INSERT INTO storage.objects VALUES ($1,$2)',
        ['product-image-drafts',pathA]
      ),
      /row-level security/
    );

    const visible=await db.query(
      'SELECT name FROM storage.objects WHERE name=$1',
      [pathB]
    );

    assert.equal(visible.rows.length,1);

    await assert.rejects(
      db.query(
        'SELECT * FROM cp_product_media.retired_images'
      ),
      /permission denied/
    );
  }

  console.log('PASS: Storage upload fence and private queue access');

  await db.exec('RESET ROLE;');

  await db.query(
    'INSERT INTO storage.objects VALUES ($1,$2)',
    ['product-image-drafts',pathA]
  );

  await db.exec('SET ROLE authenticated;');

  const hidden=await db.query(
    'SELECT name FROM storage.objects WHERE name=$1',
    [pathA]
  );

  assert.equal(hidden.rows.length,0);

  await db.exec('RESET ROLE;');

  console.log('PASS: Retired Storage object hidden');

  const remaining=await db.query(
    'SELECT id FROM public.product_images'
  );

  assert.equal(remaining.rows.length,1);
  assert.equal(remaining.rows[0].id,imageB);

  console.log('PASS: Remaining image preserved');

  await assert.rejects(
    db.exec(await rollback('13-media-retirement')),
    /Unsafe rollback blocked/
  );

  await db.exec('ROLLBACK;');

  console.log('PASS: Retirement history protected');

  // Isolated test database only.

  await db.exec(
    'DELETE FROM cp_product_media.retired_images'
  );

  await db.exec(await rollback('13-media-retirement'));
  await db.exec(await read('13-media-retirement'));

  console.log('PASS: Empty-state rollback and reapplication');

  console.log('ALL MEDIA RETIREMENT TESTS PASSED');

} finally {
  await db.close();
}
