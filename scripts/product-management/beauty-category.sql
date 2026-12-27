BEGIN;
SET LOCAL lock_timeout='5s';
CREATE OR REPLACE FUNCTION public.cp_public_category_page_v1(p_category text,p_after uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $body$
 WITH RECURSIVE tree(id) AS (
   SELECT c.id FROM public.categories c
   WHERE c.is_active IS TRUE AND char_length(btrim(p_category)) BETWEEN 1 AND 100
     AND CASE WHEN lower(btrim(p_category)) IN ('beauty','beauty & personal care')
       THEN c.id='9b97151d-4f6a-4ef6-aaf6-d4ce20da31ce'::uuid
       ELSE lower(c.name)=lower(btrim(p_category)) END
   UNION
   SELECT child.id FROM public.categories child JOIN tree t ON child.parent_id=t.id
   WHERE child.is_active IS TRUE
 ), candidates AS MATERIALIZED (
   SELECT p.id FROM public.products p JOIN tree t ON t.id=p.category_id
   WHERE (p_after IS NULL OR p.id>p_after)
     AND p.vendor_id IS NOT NULL AND p.currency='PKR'
     AND p.price BETWEEN 0.01 AND 99999999.99 AND p.price=round(p.price,2)
     AND public.cp_public_product_visible(p.id)
   ORDER BY p.id LIMIT 49
 ), docs AS MATERIALIZED (
   SELECT id,public.cp_public_storefront(id,NULL::uuid)->0 AS doc FROM candidates
 )
 SELECT coalesce(jsonb_agg(doc ORDER BY id) FILTER (WHERE doc->>'id'=id::text),'[]'::jsonb) FROM docs;
$body$;
REVOKE ALL ON FUNCTION public.cp_public_category_page_v1(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cp_public_category_page_v1(text,uuid) TO anon,authenticated;
DO $$
BEGIN
 IF jsonb_array_length(public.cp_public_category_page_v1('Beauty',NULL))=0 THEN
   RAISE EXCEPTION 'Beauty returned no visible products; rolling back';
 END IF;
END $$;
COMMIT;
SELECT item->>'category' AS category, count(*) AS first_batch
FROM jsonb_array_elements(public.cp_public_category_page_v1('Beauty',NULL)) item
GROUP BY 1;
