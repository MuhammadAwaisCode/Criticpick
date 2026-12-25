BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

CREATE TABLE cp_product_engine.official_store (
    singleton boolean PRIMARY KEY
        DEFAULT true CHECK (singleton IS TRUE),

    vendor_id uuid NOT NULL
        REFERENCES public.vendors(id)
        ON DELETE RESTRICT
);

ALTER TABLE cp_product_engine.official_store
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON cp_product_engine.official_store
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_product_media_writer,
     cp_listing_reader;

CREATE FUNCTION public.cp_public_official_storefront()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
    v_seller uuid;
    v_slug text;
    v_products jsonb;
BEGIN
    SELECT v.id, v.store_slug
    INTO v_seller, v_slug
    FROM cp_product_engine.official_store s
    JOIN public.vendors v ON v.id = s.vendor_id
    WHERE s.singleton IS TRUE
      AND v.id = v.user_id
      AND v.is_approved IS TRUE
      AND v.account_status = 'active'
      AND length(btrim(v.store_name)) > 0
      AND length(v.store_slug) <= 100
      AND v.store_slug COLLATE "C"
          ~ '^[a-z0-9]+(-[a-z0-9]+)*$';

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'slug', NULL,
            'products', '[]'::jsonb
        );
    END IF;

    IF (
        SELECT count(*)
        FROM public.vendors v
        WHERE v.id = v.user_id
          AND v.is_approved IS TRUE
          AND v.account_status = 'active'
          AND v.store_slug = v_slug
    ) <> 1 THEN
        RETURN jsonb_build_object(
            'slug', NULL,
            'products', '[]'::jsonb
        );
    END IF;

    SELECT coalesce(
        jsonb_agg(j.doc ORDER BY p.id),
        '[]'::jsonb
    )
    INTO v_products
    FROM (
        SELECT p.id
        FROM public.products p
        JOIN public.categories c
          ON c.id = p.category_id
        WHERE p.vendor_id = v_seller
          AND p.currency = 'PKR'
          AND p.price BETWEEN 0.01 AND 99999999.99
          AND p.price = round(p.price, 2)
          AND public.cp_public_product_visible(p.id)
        ORDER BY p.id
        LIMIT 6
    ) p
    CROSS JOIN LATERAL jsonb_array_elements(
        public.cp_public_storefront(p.id, NULL::uuid)
    ) j(doc)
    WHERE j.doc->>'id' = p.id::text;

    RETURN jsonb_build_object(
        'slug', v_slug,
        'products', v_products
    );
END;
$function$;

REVOKE ALL ON FUNCTION
    public.cp_public_official_storefront()
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_product_media_writer,
     cp_listing_reader;

GRANT EXECUTE ON FUNCTION
    public.cp_public_official_storefront()
TO anon, authenticated;

COMMIT;
