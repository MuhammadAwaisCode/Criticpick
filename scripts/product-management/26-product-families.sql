BEGIN;
SET LOCAL lock_timeout='5s';
-- CPV-FAMILY-OPTION is opt-in. A complete public SKU is always a real product.
CREATE FUNCTION public.cp_public_family_v1(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 WITH anchor AS MATERIALIZED (
   SELECT id,vendor_id,split_part(sku,'-',2) family,split_part(title,' / ',1) base
   FROM public.products WHERE id=p_id AND sku COLLATE "C" ~ '^CPV-[A-Z0-9]{1,32}-[A-Z0-9]{1,32}$'
   AND split_part(title,' / ',2)<>'' AND public.cp_public_product_visible(id)
 ), siblings AS MATERIALIZED (
   SELECT p.id,p.sku,split_part(p.title,' / ',2) label
   FROM anchor a JOIN public.products p ON p.vendor_id=a.vendor_id
   WHERE p.sku COLLATE "C" ~ '^CPV-[A-Z0-9]{1,32}-[A-Z0-9]{1,32}$'
   AND split_part(p.sku,'-',2)=a.family AND split_part(p.title,' / ',1)=a.base
   AND split_part(p.title,' / ',2)<>'' AND public.cp_public_product_visible(p.id)
   ORDER BY p.sku LIMIT 101
 ), docs AS MATERIALIZED (
   SELECT s.*,public.cp_public_product_detail_v1(s.id)->0 doc FROM siblings s
 )
 SELECT coalesce(jsonb_agg(doc||jsonb_build_object('sku',sku,'label',label) ORDER BY sku)
 FILTER (WHERE doc->>'id'=id::text),'[]'::jsonb)
 FROM docs WHERE EXISTS(SELECT FROM docs WHERE id=p_id AND doc->>'id'=p_id::text)
 AND (SELECT count(*) FROM siblings)<=100
 AND doc->>'category' IS NOT DISTINCT FROM (SELECT doc->>'category' FROM docs WHERE id=p_id)
$$;
REVOKE ALL ON FUNCTION public.cp_public_family_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cp_public_family_v1(uuid) TO anon,authenticated;
-- Return a representative public ID for each visible option on a catalogue page.
CREATE FUNCTION public.cp_public_family_keys_v1(p_ids uuid[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 WITH members AS MATERIALIZED (
   SELECT p.id,p.vendor_id,split_part(p.sku,'-',2) family,split_part(p.title,' / ',1) base
   FROM public.products p WHERE cardinality(p_ids) BETWEEN 1 AND 48 AND p.id=ANY(p_ids)
   AND p.sku COLLATE "C" ~ '^CPV-[A-Z0-9]{1,32}-[A-Z0-9]{1,32}$'
   AND split_part(p.title,' / ',2)<>'' AND public.cp_public_product_visible(p.id)
 ), groups AS MATERIALIZED (
   SELECT DISTINCT ON (vendor_id,family,base) *,public.cp_public_family_v1(id) docs
   FROM members ORDER BY vendor_id,family,base,id
 )
 SELECT coalesce(jsonb_object_agg(m.id::text,g.docs->0->>'id'),'{}'::jsonb)
 FROM members m JOIN groups g USING(vendor_id,family,base)
 WHERE EXISTS(SELECT FROM jsonb_array_elements(g.docs) item WHERE item->>'id'=m.id::text)
$$;
REVOKE ALL ON FUNCTION public.cp_public_family_keys_v1(uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cp_public_family_keys_v1(uuid[]) TO anon,authenticated;
COMMIT;
