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

  await db.exec(
    'ALTER TABLE public.products ADD COLUMN sku text;'+
    'ALTER TABLE public.products ADD UNIQUE(id,vendor_id);'+
    "UPDATE public.products SET sku='BASE-SKU';"
  );

  await db.exec(await read('12-draft-variants'));

  console.log('PASS: Migration 12 installed');

  const matrix=[
    {
      dimension:'Small',
      palette:'Black',
      sku:'TEST-S-BLK',
      stock:10
    },
    {
      dimension:'Medium',
      palette:'White',
      sku:'TEST-M-WHT',
      stock:20
    }
  ];

  async function save(revision,variants){
    const {rows}=await db.query(
      'SELECT public.cp_save_draft_variants($1,$2,$3::jsonb) AS result',
      [product,revision,JSON.stringify(variants)]
    );

    return rows[0].result;
  }

  async function load(){
    const {rows}=await db.query(
      'SELECT public.cp_get_draft_variants($1) AS result',
      [product]
    );

    return rows[0].result;
  }

  await actor(vendor);

  assert.equal((await load()).revision,0);

  const first=await save(0,matrix);

  assert.equal(first.revision,1);
  assert.equal(first.variant_count,2);
  assert.equal(first.draft_stock_total,30);

  const loaded=await load();

  assert.equal(loaded.revision,1);
  assert.equal(loaded.variants.length,2);
  assert.equal(loaded.variants[0].dimension,'Small');
  assert.equal(loaded.variants[0].palette,'Black');
  assert.equal(loaded.variants[1].stock,20);

  console.log('PASS: Variant matrix and stock persistence');

  const firstId=loaded.variants[0].id;

  const updated=[
    {...matrix[0],stock:15},
    matrix[1]
  ];

  assert.equal((await save(1,updated)).revision,2);

  const next=await load();

  assert.equal(next.variants[0].id,firstId);
  assert.equal(next.variants[0].stock,15);

  console.log('PASS: Variant updates and identity preservation');

  await assert.rejects(
    save(1,matrix),
    /Variant matrix changed/
  );

  console.log('PASS: Stale revision rejected');

  await assert.rejects(
    save(2,[
      matrix[0],
      {...matrix[1],sku:'test-s-blk'}
    ]),
    /Duplicate variant SKU/
  );

  await assert.rejects(
    save(2,[
      matrix[0],
      {...matrix[0],sku:'SECOND-SKU'}
    ]),
    /Duplicate variant options/
  );

  await assert.rejects(
    save(2,[
      {...matrix[0],sku:'BASE-SKU'}
    ]),
    /Variant SKU conflicts/
  );

  console.log('PASS: SKU and option uniqueness');

  for(const stock of [-1,1.5,2147483648,'10']){
    await assert.rejects(
      save(2,[{...matrix[0],stock}])
    );
  }

  await assert.rejects(
    save(2,[
      {
        ...matrix[0],
        dimension:'',
        palette:''
      }
    ]),
    /Invalid variant options/
  );

  assert.equal((await load()).revision,2);

  console.log('PASS: Input validation and failed-write protection');

  await assert.rejects(
    db.query('SELECT * FROM cp_product_engine.variants'),
    /permission denied/
  );

  await actor(other);

  await assert.rejects(
    load(),
    /Editable product required/
  );

  await assert.rejects(
    save(2,matrix),
    /Editable product required/
  );

  console.log('PASS: Private table and cross-vendor protection');

  await db.exec('RESET ROLE; SET ROLE anon;');

  await assert.rejects(
    load(),
    /permission denied/
  );

  await db.exec('RESET ROLE;');

  console.log('PASS: Anonymous access blocked');

  await assert.rejects(
    db.query(
      'UPDATE public.products SET is_approved=true WHERE id=$1',
      [product]
    ),
    /Variant commerce integration is not ready/
  );

  console.log('PASS: Premature variant publication blocked');

  await actor(vendor);

  assert.equal(
    (await save(2,[updated[0]])).variant_count,
    1
  );

  assert.equal((await load()).variants.length,1);

  assert.equal(
    (await save(3,[])).variant_count,
    0
  );

  assert.equal((await load()).variants.length,0);

  console.log('PASS: Variant removal and empty matrix');

  await db.exec('RESET ROLE;');

  await assert.rejects(
    db.exec(await rollback('12-draft-variants')),
    /Destructive rollback blocked/
  );

  await db.exec('ROLLBACK;');

  console.log('PASS: Destructive rollback blocked');

  // Isolated test fixtures only.

  await db.exec(
    'DELETE FROM cp_product_engine.variant_sets'
  );

  await db.exec(await rollback('12-draft-variants'));
  await db.exec(await read('12-draft-variants'));

  console.log('PASS: Rollback and reapplication');

  console.log('ALL VARIANT FOUNDATION TESTS PASSED');

} finally {
  await db.close();
}
