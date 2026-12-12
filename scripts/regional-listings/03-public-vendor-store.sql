-- Apply after regional-listings/02. Public store fields are limited to canonical name and slug.
BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';
CREATE FUNCTION public.cp_public_vendor_store_v1(p_slug text,p_after uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE seller uuid; display_name text; page jsonb;
BEGIN
 IF p_slug IS NULL OR length(p_slug)>100 OR p_slug COLLATE "C" !~ '^[a-z0-9]+(-[a-z0-9]+)*$' THEN RETURN NULL; END IF;
 BEGIN
  SELECT id,store_name INTO STRICT seller,display_name FROM public.vendors
  WHERE id=user_id AND is_approved AND account_status='active' AND store_slug=p_slug;
 EXCEPTION WHEN no_data_found OR too_many_rows THEN RETURN NULL; END;
 IF display_name IS NULL OR length(btrim(display_name))=0 THEN RETURN NULL; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.id),'[]') INTO page FROM (
 SELECT p.id,pub.doc->>'name' AS name,pub.doc->>'description' AS description,pub.doc->>'price' AS price,
 'PKR'::text AS currency,pub.doc->'in_stock' AS in_stock,pub.doc->'image_ids' AS image_ids
 FROM public.products p CROSS JOIN LATERAL (SELECT cp_market.public_product(p.id) doc OFFSET 0) pub
 WHERE p.vendor_id=seller AND (p_after IS NULL OR p.id>p_after) AND pub.doc IS NOT NULL ORDER BY p.id LIMIT 25) q;
 IF jsonb_array_length(page)=0 AND (p_after IS NULL OR NOT EXISTS(SELECT FROM public.products p WHERE p.vendor_id=seller AND cp_market.public_product(p.id) IS NOT NULL)) THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('slug',p_slug,'name',display_name,'products',page);
END $$;
GRANT CREATE ON SCHEMA public TO cp_listing_reader;
ALTER FUNCTION public.cp_public_vendor_store_v1(text,uuid) OWNER TO cp_listing_reader;
REVOKE CREATE ON SCHEMA public FROM cp_listing_reader;
REVOKE ALL ON FUNCTION public.cp_public_vendor_store_v1(text,uuid) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION public.cp_public_vendor_store_v1(text,uuid) TO anon,authenticated;
COMMIT;
