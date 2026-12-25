BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.cp_public_product_detail_v1(
    p_product_id uuid
)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
    SELECT coalesce(
        jsonb_agg(
            j.doc || jsonb_build_object(
                'seller',
                CASE
                    WHEN length(btrim(v.store_name)) > 0
                    THEN jsonb_build_object(
                        'name', btrim(v.store_name),
                        'slug',
                        CASE
                            WHEN length(v.store_slug) <= 100
                             AND v.store_slug COLLATE "C"
                                 ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
                             AND (
                                 SELECT count(*)
                                 FROM public.vendors s
                                 WHERE s.store_slug = v.store_slug
                                   AND s.id = s.user_id
                                   AND s.is_approved IS TRUE
                                   AND s.account_status = 'active'
                             ) = 1
                            THEN v.store_slug
                            ELSE NULL
                        END
                    )
                    ELSE NULL
                END
            )
        ),
        '[]'::jsonb
    )
    FROM public.products p
    JOIN public.vendors v ON v.id = p.vendor_id
    CROSS JOIN LATERAL jsonb_array_elements(
        public.cp_public_storefront(p.id, NULL::uuid)
    ) j(doc)
    WHERE p.id = p_product_id
      AND v.id = v.user_id
      AND v.is_approved IS TRUE
      AND v.account_status = 'active'
      AND j.doc->>'id' = p.id::text;
$function$;

REVOKE ALL ON FUNCTION
    public.cp_public_product_detail_v1(uuid)
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, cp_product_media_writer,
     cp_listing_reader;

GRANT EXECUTE ON FUNCTION
    public.cp_public_product_detail_v1(uuid)
TO anon, authenticated;

COMMIT;
