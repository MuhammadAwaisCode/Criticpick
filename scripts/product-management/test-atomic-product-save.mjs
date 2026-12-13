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

  await db.exec(`
    ALTER TABLE public.products
      ADD COLUMN title text,
      ADD COLUMN description text,
      ADD COLUMN category_id uuid,
      ADD COLUMN sku text,
      ADD COLUMN slug text;

    -- Isolated fixture for the existing core save RPC.

    CREATE FUNCTION public.save_product_draft(
      p_vendor_id uuid,
      p_category_id uuid,
      p_title text,
      p_description text,
      p_price numeric,
      p_sku text,
      p_slug text,
      p_product_id uuid
    )
    RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO 'pg_catalog','pg_temp'
    AS $core$
    DECLARE v_id uuid;
    BEGIN
      IF public.cp_catalog_vendor_access(p_vendor_id)
         IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Unauthorized vendor';
      END IF;

      IF p_price IS NULL OR p_price <= 0
         OR p_title IS NULL OR btrim(p_title) = '' THEN
        RAISE EXCEPTION 'Invalid core fields';
      END IF;

      IF p_product_id IS NULL THEN
        INSERT INTO public.products (
          id,vendor_id,currency,price,is_approved,
          title,description,category_id,sku,slug
        )
        VALUES (
          gen_random_uuid(),p_vendor_id,'PKR',p_price,false,
          p_title,p_description,p_category_id,p_sku,p_slug
        )
        RETURNING id INTO v_id;
      ELSE
        UPDATE public.products
        SET title=p_title,
            description=p_description,
            price=p_price,
            category_id=p_category_id,
            sku=p_sku,
            slug=p_slug
        WHERE id=p_product_id
          AND vendor_id=p_vendor_id
          AND currency='PKR'
          AND is_approved IS FALSE
        RETURNING id INTO v_id;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Editable product required';
        END IF;
      END IF;

      RETURN jsonb_build_object(
        'product_id',v_id,
        'vendor_id',p_vendor_id,
        'currency','PKR',
        'status','draft',
        'is_approved',false
      );
    END;
    $core$;
  `);

  await db.exec(await read('11-atomic-product-save'));

  console.log('PASS: Migration 11 applied');

  const request = n =>
    '40000000-0000-4000-8000-' +
    String(n).padStart(12,'0');

  const complete = (
    n,
    id = null,
    revision = 0,
    price = 1000,
    compare = 1500,
    title = 'Private Test Product'
  ) => `
    SELECT public.cp_save_complete_product(
      '${request(n)}',
      ${id ? "'" + id + "'" : 'NULL'},
      ${revision},
      '50000000-0000-4000-8000-000000000001',
      '${title}',
      'Private test description',
      ${price},
      'TEST-SKU-01',
      'private-test-product',
      ${compare},
      ARRAY['Beauty','Skincare'],
      'skin care',
      true,
      0.5000,
      'kg',
      10.5,
      5,
      8
    ) AS result
  `;

  const getComplete = id => `
    SELECT public.cp_get_complete_product(
      '${id}'
    ) AS result
  `;

  const countProducts = async () => {
    await db.exec('RESET ROLE;');
    return Number(await scalar(
      'SELECT count(*) AS result FROM public.products'
    ));
  };

  const initialCount = await countProducts();

  await actor(vendor);

  await assert.rejects(
    db.query(complete(1,null,0,1000,500)),
    /Invalid compare price/
  );

  assert.equal(await countProducts(),initialCount);

  console.log('PASS: Invalid details roll back product creation');

  await actor(vendor);

  const first = await scalar(complete(2));

  assert.equal(first.revision,1);
  assert.equal(first.vendor_id,vendor);
  assert.equal(first.is_approved,false);
  assert.equal(first.replayed,false);

  const id = first.product_id;

  const loaded = await scalar(getComplete(id));

  assert.equal(loaded.product.id,id);
  assert.equal(loaded.revision,1);
  assert.equal(Number(loaded.product.price),1000);
  assert.equal(Number(loaded.details.compare_price),1500);
  assert.deepEqual(loaded.details.tags,['Beauty','Skincare']);
  assert.equal(loaded.details.meta_keywords,'skin care');
  assert.equal(loaded.details.cross_border_requested,true);
  assert.equal(Number(loaded.details.weight),0.5);
  assert.equal(loaded.details.weight_unit,'kg');
  assert.equal(Number(loaded.details.length_cm),10.5);
  assert.equal(Number(loaded.details.width_cm),5);
  assert.equal(Number(loaded.details.height_cm),8);

  console.log('PASS: Core product and all additional attributes saved and loaded');

  const replay = await scalar(complete(2));

  assert.equal(replay.product_id,id);
  assert.equal(replay.revision,1);
  assert.equal(replay.replayed,true);

  assert.equal(
    await countProducts(),
    initialCount+1
  );

  console.log('PASS: Duplicate request does not create duplicate product');

  await actor(vendor);

  await assert.rejects(
    db.query(complete(2,null,0,1100)),
    /Request ID already used with different data/
  );

  console.log('PASS: Request ID payload mismatch rejected');

  await assert.rejects(
    db.query(complete(3,id,1,2000,1500,'Invalid update')),
    /Invalid compare price/
  );

  const unchanged = await scalar(getComplete(id));

  assert.equal(Number(unchanged.product.price),1000);
  assert.equal(unchanged.product.title,'Private Test Product');
  assert.equal(unchanged.revision,1);

  console.log('PASS: Failed update rolls back core changes');

  const updated = await scalar(
    complete(4,id,1,1200,1600,'Updated Product')
  );

  assert.equal(updated.product_id,id);
  assert.equal(updated.revision,2);

  await assert.rejects(
    db.query(complete(5,id,1,1300,1600,'Stale update')),
    /Product changed/
  );

  const final = await scalar(getComplete(id));

  assert.equal(final.product.title,'Updated Product');
  assert.equal(Number(final.product.price),1200);
  assert.equal(final.revision,2);

  console.log('PASS: Update persistence and stale revision protection');

  await assert.rejects(
    db.query('SELECT * FROM cp_product_engine.save_requests'),
    /permission denied/
  );

  await actor(other);

  await assert.rejects(
    db.query(getComplete(id)),
    /Editable product required/
  );

  await assert.rejects(
    db.query(complete(6,id,2)),
    /Editable product required/
  );

  console.log('PASS: Private save history and cross-vendor access protected');

  await db.exec(`
    RESET ROLE;
    UPDATE public.test_vendors
    SET active=false WHERE id='${vendor}';
  `);

  await actor(vendor);

  await assert.rejects(
    db.query(complete(7,id,2)),
    /Authorized vendor required/
  );

  await db.exec(`
    RESET ROLE;
    UPDATE public.test_vendors
    SET active=true WHERE id='${vendor}';

    UPDATE public.products
    SET is_approved=true WHERE id='${id}';
  `);

  await actor(vendor);

  await assert.rejects(
    db.query(complete(8,id,2)),
    /Editable product required/
  );

  await assert.rejects(
    db.query(complete(2)),
    /Editable product required/
  );

  console.log('PASS: Suspended vendor and approved product restrictions');

  await db.exec('RESET ROLE; SET ROLE anon;');

  await assert.rejects(
    db.query(getComplete(id)),
    /permission denied/
  );

  await assert.rejects(
    db.query(complete(9)),
    /permission denied/
  );

  await db.exec('RESET ROLE;');

  console.log('PASS: Anonymous save and read access denied');

  await assert.rejects(
    db.exec(await rollback('11-atomic-product-save')),
    /Destructive rollback blocked/
  );

  await db.exec('ROLLBACK;');

  console.log('PASS: Save history protected against destructive rollback');


  // Isolated test database only.
  await db.exec('DELETE FROM cp_product_engine.save_requests');

  await db.exec(await rollback('11-atomic-product-save'));
  await db.exec(await read('11-atomic-product-save'));


  console.log('PASS: Empty-state rollback and reapplication');

  console.log('ALL ATOMIC PRODUCT SAVE TESTS PASSED');

} finally {
  await db.close();
}
