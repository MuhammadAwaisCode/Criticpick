BEGIN;

SET LOCAL lock_timeout = '5s';

-- Internal shared representative selection.
CREATE FUNCTION public.cp_catalogue_representatives_v2(
    p_category text,
    p_vendor uuid,
    p_after uuid,
    p_limit integer,
    p_query text DEFAULT ''
)
RETURNS TABLE(id uuid, family_key uuid)
LANGUAGE sql
STABLE
SET search_path = pg_catalog, pg_temp
AS $function$

WITH RECURSIVE category_tree(id) AS (
    SELECT c.id
    FROM public.categories c
    WHERE c.is_active IS TRUE
      AND CASE
          WHEN lower(btrim(p_category)) IN (
              'beauty', 'beauty & personal care'
          )
          THEN c.id =
              '9b97151d-4f6a-4ef6-aaf6-d4ce20da31ce'::uuid
          ELSE lower(c.name) = lower(btrim(p_category))
      END

    UNION

    SELECT c.id
    FROM public.categories c
    JOIN category_tree t ON c.parent_id = t.id
    WHERE c.is_active IS TRUE
),

eligible AS MATERIALIZED (
    SELECT
        p.id,
        p.vendor_id,
        p.category_id,
        p.sku,
        p.title,
        CASE
            WHEN p.sku COLLATE "C" ~
                '^CPV-[A-Z0-9]{1,32}-[A-Z0-9]{1,32}$'
            AND split_part(p.title, ' / ', 2) <> ''
            THEN split_part(p.sku, '-', 2)
            ELSE NULL
        END AS family_code,
        split_part(p.title, ' / ', 1) AS family_name,
        (
            p_query = ''
            OR strpos(lower(p.title), lower(p_query)) > 0
            OR strpos(lower(c.name), lower(p_query)) > 0
            OR strpos(lower(p.sku), lower(p_query)) > 0
        ) AS matches_query
    FROM public.products p
    JOIN public.categories c ON c.id = p.category_id
    WHERE p.vendor_id IS NOT NULL
      AND (p_vendor IS NULL OR p.vendor_id = p_vendor)
      AND p.currency = 'PKR'
      AND p.price BETWEEN 0.01 AND 99999999.99
      AND p.price = round(p.price, 2)
      AND char_length(btrim(p_category)) BETWEEN 1 AND 100
      AND char_length(p_query) <= 120
      AND public.cp_public_product_visible(p.id)
      AND (
          p_category = 'All'
          OR p.category_id IN (SELECT id FROM category_tree)
      )
),

family_counts AS MATERIALIZED (
    SELECT
        f.vendor_id,
        f.family_code,
        f.family_name,
        count(*) AS family_size
    FROM (
        SELECT DISTINCT
            vendor_id, family_code, family_name
        FROM eligible
        WHERE family_code IS NOT NULL
    ) f
    JOIN public.products p
      ON p.vendor_id = f.vendor_id
     AND split_part(p.sku, '-', 2) = f.family_code
     AND split_part(p.title, ' / ', 1) = f.family_name
    WHERE p.sku COLLATE "C" ~
        '^CPV-[A-Z0-9]{1,32}-[A-Z0-9]{1,32}$'
      AND split_part(p.title, ' / ', 2) <> ''
      AND public.cp_public_product_visible(p.id)
    GROUP BY f.vendor_id, f.family_code, f.family_name
),

ranked AS MATERIALIZED (
    SELECT
        e.*,
        row_number() OVER family_window AS family_position,
        coalesce(f.family_size, 1) AS family_size,
        bool_or(e.matches_query) OVER (
            PARTITION BY
                e.vendor_id,
                e.category_id,
                e.family_code,
                e.family_name
        ) AS family_matches
    FROM eligible e
    LEFT JOIN family_counts f
      USING (vendor_id, family_code, family_name)
    WINDOW family_window AS (
        PARTITION BY
            vendor_id,
            category_id,
            family_code,
            family_name
        ORDER BY sku COLLATE "C", id
    )
),

representatives AS MATERIALIZED (
    SELECT
        id,
        CASE
            WHEN family_code IS NOT NULL
             AND family_size BETWEEN 1 AND 100
            THEN id
            ELSE NULL
        END AS family_key
    FROM ranked
    WHERE (
        (family_code IS NULL OR family_size > 100)
        AND matches_query
    ) OR (
        family_code IS NOT NULL
        AND family_size BETWEEN 1 AND 100
        AND family_position = 1
        AND family_matches
    )
),

page AS MATERIALIZED (
    SELECT *
    FROM representatives
    WHERE p_after IS NULL OR id > p_after
    ORDER BY id
    LIMIT p_limit
)

SELECT page.id, page.family_key
FROM page
ORDER BY page.id;

$function$;

REVOKE ALL ON FUNCTION
    public.cp_catalogue_representatives_v2(text, uuid, uuid, integer, text)
FROM PUBLIC, anon, authenticated, service_role;

-- Public marketplace catalogue.
CREATE FUNCTION public.cp_public_catalogue_page_v2(
    p_category text DEFAULT 'All',
    p_after uuid DEFAULT NULL,
    p_query text DEFAULT ''
)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$

WITH page AS MATERIALIZED (
    SELECT *
    FROM public.cp_catalogue_representatives_v2(
        p_category, NULL::uuid, p_after, 49, p_query
    )
),

documents AS (
    SELECT
        p.id,
        j.doc || jsonb_build_object(
            'family_key', p.family_key
        ) AS doc
    FROM page p
    CROSS JOIN LATERAL jsonb_array_elements(
        public.cp_public_storefront(
            p.id,
            NULL::uuid
        )
    ) j(doc)
    WHERE j.doc->>'id' = p.id::text
)

SELECT coalesce(
    jsonb_agg(doc ORDER BY id),
    '[]'::jsonb
)
FROM documents;


$function$;

REVOKE ALL ON FUNCTION
    public.cp_public_catalogue_page_v2(text, uuid, text)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.cp_public_catalogue_page_v2(text, uuid, text)
TO anon, authenticated;

-- Vendor storefront with grouping before pagination.
CREATE FUNCTION public.cp_public_vendor_store_v2(
    p_slug text,
    p_after uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
    seller uuid;
    display_name text;
    page jsonb;
BEGIN
    IF p_slug IS NULL
       OR length(p_slug) > 100
       OR p_slug COLLATE "C" !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    THEN RETURN NULL;
    END IF;

    BEGIN
        SELECT id, store_name
        INTO STRICT seller, display_name
        FROM public.vendors
        WHERE id = user_id
          AND is_approved
          AND account_status = 'active'
          AND store_slug = p_slug;
    EXCEPTION
        WHEN no_data_found OR too_many_rows THEN
            RETURN NULL;
    END;

    IF display_name IS NULL
       OR length(btrim(display_name)) = 0
    THEN RETURN NULL;
    END IF;

    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', p.id,
                'family_key', p.family_key,
                'currency', 'PKR',
                'name', pub.doc->>'name',
                'description', pub.doc->>'description',
                'price', pub.doc->>'price',
                'in_stock', pub.doc->'in_stock',
                'image_ids', pub.doc->'image_ids'
            )
            ORDER BY p.id
        ),
        '[]'::jsonb
    )
    INTO page
    FROM public.cp_catalogue_representatives_v2(
        'All', seller, p_after, 25
    ) p
    CROSS JOIN LATERAL (
        SELECT cp_market.public_product(p.id) AS doc
        OFFSET 0
    ) pub
    WHERE pub.doc IS NOT NULL;

    RETURN jsonb_build_object(
        'slug', p_slug,
        'name', display_name,
        'products', page
    );
END;
$function$;

REVOKE ALL ON FUNCTION
    public.cp_public_vendor_store_v2(text, uuid)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.cp_public_vendor_store_v2(text, uuid)
TO anon, authenticated;

-- Official storefront: six unique product cards.
CREATE FUNCTION public.cp_public_official_storefront_v2()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
    seller uuid;
    slug text;
    products jsonb;
BEGIN
    SELECT v.id, v.store_slug
    INTO seller, slug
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
          AND v.store_slug = slug
    ) <> 1 THEN
        RETURN jsonb_build_object(
            'slug', NULL,
            'products', '[]'::jsonb
        );
    END IF;

    SELECT coalesce(
        jsonb_agg(
            j.doc || jsonb_build_object(
                'family_key', p.family_key
            )
            ORDER BY p.id
        ),
        '[]'::jsonb
    )
    INTO products
    FROM public.cp_catalogue_representatives_v2(
        'All', seller, NULL::uuid, 6
    ) p
    CROSS JOIN LATERAL jsonb_array_elements(
        public.cp_public_storefront(p.id, NULL::uuid)
    ) j(doc)
    WHERE j.doc->>'id' = p.id::text;

    RETURN jsonb_build_object(
        'slug', slug,
        'products', products
    );
END;
$function$;

REVOKE ALL ON FUNCTION
    public.cp_public_official_storefront_v2()
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.cp_public_official_storefront_v2()
TO anon, authenticated;

COMMIT;
