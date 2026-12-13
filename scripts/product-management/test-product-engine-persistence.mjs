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

  await db.exec(await read(files.order));
  await db.exec(await read(files.details));

  console.log('PASS: Both forward migrations');

  await actor(vendor);

  assert.equal(
    await scalar(order(
      [imageA,imageB],
      [imageB,imageA]
    )),
    true
  );

  await assert.rejects(
    db.query(order(
      [imageA,imageB],
      [imageB,imageA]
    )),
    /Invalid or stale image order/
  );

  await assert.rejects(
    db.query(order(
      [imageB,imageA],
      [imageA,imageA]
    )),
    /Invalid or stale image order/
  );

  await db.exec('RESET ROLE;');

  const ordered = await db.query(`
    SELECT id,is_main,sort_order
    FROM public.product_images
    ORDER BY sort_order
  `);

  assert.deepEqual(
    ordered.rows.map(r => r.id),
    [imageB,imageA]
  );

  assert.equal(ordered.rows[1].is_main,true);

  console.log(
    'PASS: Persistent ordering, primary preservation and stale-order rejection'
  );

  await db.exec(`
    INSERT INTO cp_product_media.reservations
    VALUES (
      'pending-test-image',
      '${product}',
      now() + interval '1 hour'
    );
  `);

  await actor(vendor);

  await assert.rejects(
    db.query(order(
      [imageB,imageA],
      [imageA,imageB]
    )),
    /Finish pending image uploads first/
  );

  console.log('PASS: Reordering blocked during pending upload');

  assert.equal((await scalar(load)).exists,false);

  const first = await scalar(save(0));

  assert.equal(first.revision,1);
  assert.equal(first.product_id,product);

  const result = await scalar(load);

  assert.equal(result.exists,true);
  assert.equal(result.revision,1);
  assert.equal(Number(result.details.compare_price),1500);
  assert.deepEqual(result.details.tags,['Beauty','Skin Care']);
  assert.equal(result.details.cross_border_requested,true);
  assert.equal(Number(result.details.weight),0.5);
  assert.equal(result.details.weight_unit,'kg');
  assert.equal(Number(result.details.length_cm),10.5);
  assert.equal(Number(result.details.width_cm),5);
  assert.equal(Number(result.details.height_cm),8);

  console.log('PASS: All additional product attributes persist and reload');

  await assert.rejects(
    db.query(save(0)),
    /Product changed/
  );

  await assert.rejects(
    db.query(save(1,'500')),
    /Invalid compare price/
  );

  await assert.rejects(
    db.query(save(1,'1500',"ARRAY['Beauty','beauty']")),
    /Invalid or duplicate product tags/
  );

  await assert.rejects(
    db.query(save(1,'1500',"ARRAY['Beauty']","'invalid'")),
    /Invalid weight/
  );

  assert.equal((await scalar(load)).revision,1);

  assert.equal(
    (await scalar(save(1,'1600'))).revision,2
  );

  assert.equal(
    Number((await scalar(load)).details.compare_price),
    1600
  );

  console.log('PASS: Revision protection, validation and updates');

  await assert.rejects(
    db.query('SELECT * FROM cp_product_engine.details'),
    /permission denied/
  );

  await actor(other);

  await assert.rejects(
    db.query(load),
    /Editable product required/
  );

  await assert.rejects(
    db.query(save(2)),
    /Editable product required/
  );

  await assert.rejects(
    db.query(order([imageB,imageA],[imageA,imageB])),
    /Editable product required/
  );

  console.log('PASS: Direct table access and cross-vendor access denied');

  await db.exec(`
    RESET ROLE;
    UPDATE public.test_vendors SET active=false
    WHERE id='${vendor}';
  `);

  await actor(vendor);

  await assert.rejects(
    db.query(save(2)),
    /Authorized vendor required/
  );

  await db.exec(`
    RESET ROLE;
    UPDATE public.test_vendors SET active=true
    WHERE id='${vendor}';

    UPDATE public.products SET is_approved=true
    WHERE id='${product}';
  `);

  await actor(vendor);

  await assert.rejects(
    db.query(save(2)),
    /Editable product required/
  );

  console.log('PASS: Suspended vendor and approved product restrictions');

  await db.exec('RESET ROLE; SET ROLE anon;');

  await assert.rejects(
    db.query(load),
    /permission denied/
  );

  await db.exec('RESET ROLE;');

  console.log('PASS: Anonymous access denied');

  await assert.rejects(
    db.exec(await rollback(files.details)),
    /Destructive rollback blocked/
  );

  await db.exec('ROLLBACK;');

  console.log('PASS: Destructive rollback prevented');

  // Only remove fixture data in this isolated database.
  await db.exec('DELETE FROM cp_product_engine.details;');

  await db.exec(await rollback(files.details));
  await db.exec(await rollback(files.order));

  await db.exec(await read(files.order));
  await db.exec(await read(files.details));

  console.log('PASS: Empty-state rollback and reapplication');

  console.log(
    'ALL PRODUCT ENGINE PERSISTENCE TESTS PASSED'
  );

} finally {
  await db.close();
}
