-- After vendor-markets/04 and regional-listings/01. PostgreSQL 15+.
BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM pg_proc WHERE oid='public.cp_public_storefront(uuid,uuid)'::regprocedure
   AND prosecdef AND has_function_privilege('anon',oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'Review anonymous canonical product reader before installation'; END IF;
END $$;
CREATE TABLE cp_market.listing_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product_id uuid NOT NULL, vendor_id uuid NOT NULL,
 market_code text NOT NULL, revision integer NOT NULL, access_version timestamptz NOT NULL,
 price numeric(10,2) NOT NULL, currency text NOT NULL, submitted_at timestamptz NOT NULL DEFAULT now(),
 state text NOT NULL DEFAULT 'submitted' CHECK(state IN ('submitted','published','rejected','withdrawn')),
 reviewer uuid, reason text, decided_at timestamptz, withdrawn_at timestamptz, withdrawn_by uuid,
 UNIQUE(product_id,vendor_id,market_code,revision,access_version),
 FOREIGN KEY(product_id,vendor_id,market_code) REFERENCES cp_market.product_drafts(product_id,vendor_id,market_code) ON DELETE RESTRICT
);
CREATE INDEX listing_reviews_market ON cp_market.listing_reviews(market_code,product_id) WHERE state='published';
CREATE INDEX listing_reviews_pending ON cp_market.listing_reviews(submitted_at,id) WHERE state='submitted';
ALTER TABLE cp_market.listing_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cp_market.listing_reviews FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT SELECT,INSERT,UPDATE(state,reviewer,reason,decided_at,withdrawn_at,withdrawn_by) ON cp_market.listing_reviews TO criticpick_vendor_executor;
CREATE POLICY review_read ON cp_market.listing_reviews FOR SELECT TO criticpick_vendor_executor
 USING(vendor_id=criticpick_private.session_uid() OR public.is_superadmin());
CREATE POLICY review_submit ON cp_market.listing_reviews FOR INSERT TO criticpick_vendor_executor
 WITH CHECK(vendor_id=criticpick_private.session_uid() AND state='submitted');
CREATE POLICY review_update ON cp_market.listing_reviews FOR UPDATE TO criticpick_vendor_executor
 USING(vendor_id=criticpick_private.session_uid() OR public.is_superadmin())
 WITH CHECK(vendor_id=criticpick_private.session_uid() OR public.is_superadmin());

-- Keep anonymous reads independent of the vendor/admin executor's ownership policies.
CREATE ROLE cp_listing_reader NOLOGIN NOBYPASSRLS NOINHERIT;
GRANT cp_listing_reader TO postgres;
GRANT USAGE ON SCHEMA public,cp_market TO cp_listing_reader;
GRANT SELECT ON cp_market.listing_reviews TO cp_listing_reader;
GRANT SELECT(product_id,vendor_id,market_code,revision,available) ON cp_market.product_drafts TO cp_listing_reader;
GRANT SELECT(code,currency) ON cp_market.markets TO cp_listing_reader;
GRANT SELECT(vendor_id,market_code,state,updated_at) ON cp_market.vendor_access TO cp_listing_reader;
GRANT SELECT(id,vendor_id) ON public.products TO cp_listing_reader;
CREATE POLICY published_review ON cp_market.listing_reviews FOR SELECT TO cp_listing_reader USING(state='published');
CREATE POLICY readable_draft ON cp_market.product_drafts FOR SELECT TO cp_listing_reader USING(available);
CREATE POLICY readable_market ON cp_market.markets FOR SELECT TO cp_listing_reader USING(true);
CREATE POLICY approved_market ON cp_market.vendor_access FOR SELECT TO cp_listing_reader USING(state='approved');
GRANT SELECT(id,user_id,store_slug,store_name,is_approved,account_status) ON public.vendors TO cp_listing_reader;
CREATE POLICY listing_vendor_public ON public.vendors FOR SELECT TO cp_listing_reader
 USING(id=user_id AND is_approved AND account_status='active');
CREATE POLICY listing_product_owner ON public.products FOR SELECT TO cp_listing_reader USING(true);
GRANT EXECUTE ON FUNCTION public.cp_public_storefront(uuid,uuid) TO cp_listing_reader;

-- Call the existing public reader for each candidate, projecting only public catalogue fields.
CREATE FUNCTION cp_market.public_product(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('price',j->>'price','name',j->>'name','in_stock',(j->>'in_stock')::boolean,'description',j->>'description','image_ids',j->'image_ids')
 FROM public.cp_public_storefront(p_product_id=>p_id,p_after=>NULL::uuid) x
 CROSS JOIN LATERAL jsonb_array_elements(CASE jsonb_typeof(to_jsonb(x)) WHEN 'array' THEN to_jsonb(x) ELSE jsonb_build_array(to_jsonb(x)) END) j
 WHERE j->>'id'=p_id::text AND j->>'currency'='PKR' AND jsonb_typeof(j->'name')='string'
 AND length(btrim(j->>'name'))>0 AND jsonb_typeof(j->'in_stock')='boolean' AND jsonb_typeof(j->'image_ids')='array'
$$;
GRANT CREATE ON SCHEMA cp_market TO cp_listing_reader;
ALTER FUNCTION cp_market.public_product(uuid) OWNER TO cp_listing_reader;
REVOKE CREATE ON SCHEMA cp_market FROM cp_listing_reader;
REVOKE ALL ON FUNCTION cp_market.public_product(uuid) FROM PUBLIC,authenticated,anon,service_role,authenticator;
GRANT EXECUTE ON FUNCTION cp_market.public_product(uuid) TO criticpick_vendor_executor;

CREATE FUNCTION public.cp_regional_catalogue_v1(p_market text,p_after uuid DEFAULT NULL,p_product uuid DEFAULT NULL,p_store text DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY id),'[]') FROM (
 SELECT v.store_slug,v.store_name,r.product_id AS id,r.market_code AS market,r.price::text,r.currency,product.doc->>'name' AS name,
 product.doc->>'description' AS description, product.doc->'image_ids' AS image_ids, product.doc->'in_stock' AS in_stock
 FROM cp_market.listing_reviews r
 JOIN cp_market.product_drafts d USING(product_id,vendor_id,market_code,revision)
 JOIN cp_market.vendor_access a USING(vendor_id,market_code)
 JOIN cp_market.markets m ON m.code=r.market_code AND m.currency=r.currency
 JOIN public.products p ON p.id=r.product_id AND p.vendor_id=r.vendor_id
 JOIN public.vendors v ON v.id=p.vendor_id AND v.id=v.user_id AND v.is_approved AND v.account_status='active'
 CROSS JOIN LATERAL (SELECT cp_market.public_product(r.product_id) doc OFFSET 0) product
 WHERE r.state='published' AND d.available AND a.state='approved' AND a.updated_at=r.access_version
 AND (p_store IS NULL OR (v.store_slug=p_store AND (SELECT count(*) FROM public.vendors sv WHERE sv.store_slug=p_store AND sv.is_approved AND sv.account_status='active' AND sv.user_id=sv.id)=1))
 AND r.market_code=p_market AND (p_after IS NULL OR r.product_id>p_after)
 AND (p_product IS NULL OR r.product_id=p_product) AND product.doc IS NOT NULL
 ORDER BY r.product_id LIMIT 25) page
$$;
GRANT CREATE ON SCHEMA public TO cp_listing_reader;
ALTER FUNCTION public.cp_regional_catalogue_v1(text,uuid,uuid,text) OWNER TO cp_listing_reader;
REVOKE CREATE ON SCHEMA public FROM cp_listing_reader;
REVOKE ALL ON FUNCTION public.cp_regional_catalogue_v1(text,uuid,uuid,text) FROM PUBLIC,authenticated,anon,service_role,authenticator;
GRANT EXECUTE ON FUNCTION public.cp_regional_catalogue_v1(text,uuid,uuid,text) TO anon,authenticated;

CREATE FUNCTION public.cp_listing_reviews_v1(p_product uuid DEFAULT NULL,p_after integer DEFAULT 0,p_state text DEFAULT 'submitted') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); result jsonb;
BEGIN
 IF actor IS NULL OR p_after IS NULL OR p_after<0 THEN RAISE EXCEPTION 'Invalid session or page'; END IF;
 IF p_product IS NULL THEN
  IF public.is_superadmin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 ELSE
  IF public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Vendor required' USING ERRCODE='42501'; END IF;
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.submitted_at DESC,q.id),'[]') INTO result FROM (
 SELECT r.id,r.product_id,r.vendor_id,r.market_code,r.revision,r.price::text,r.currency,r.state,r.reason,r.submitted_at
 FROM cp_market.listing_reviews r WHERE (p_product IS NULL AND r.state=p_state AND p_state IN ('submitted','published'))
 OR (p_product IS NOT NULL AND r.product_id=p_product AND r.vendor_id=actor)
 ORDER BY r.submitted_at DESC,r.id LIMIT 50 OFFSET p_after) q;
 RETURN result;
END $$;
CREATE FUNCTION public.cp_submit_listing_v1(p_product uuid,p_market text,p_revision integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); receipt cp_market.listing_reviews;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Vendor required' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cp_market:'||actor::text,0));
 INSERT INTO cp_market.listing_reviews(product_id,vendor_id,market_code,revision,access_version,price,currency)
 SELECT d.product_id,d.vendor_id,d.market_code,d.revision,a.updated_at,d.price,m.currency FROM cp_market.product_drafts d
 JOIN cp_market.vendor_access a USING(vendor_id,market_code) JOIN cp_market.markets m ON m.code=d.market_code
 JOIN public.products p ON p.id=d.product_id AND p.vendor_id=actor
 WHERE d.product_id=p_product AND d.market_code=p_market AND d.vendor_id=actor AND d.revision=p_revision
 AND d.available AND a.state='approved' AND cp_market.public_product(p.id) IS NOT NULL
 ON CONFLICT DO NOTHING RETURNING * INTO receipt;
 IF receipt.id IS NULL THEN
  SELECT r.* INTO receipt FROM cp_market.listing_reviews r JOIN cp_market.vendor_access a USING(vendor_id,market_code)
  WHERE r.product_id=p_product AND r.vendor_id=actor AND r.market_code=p_market AND r.revision=p_revision AND r.state='submitted'
  AND r.access_version=a.updated_at AND a.state='approved' AND EXISTS (SELECT FROM cp_market.product_drafts d
  WHERE d.product_id=p_product AND d.vendor_id=actor AND d.market_code=p_market AND d.revision=p_revision AND d.available);
 END IF;
 IF receipt.id IS NULL THEN RAISE EXCEPTION 'Current available draft and public product required' USING ERRCODE='40001'; END IF;
 RETURN to_jsonb(receipt);
END $$;
CREATE POLICY admin_review_draft ON cp_market.product_drafts FOR SELECT TO criticpick_vendor_executor USING(public.is_superadmin());
CREATE POLICY admin_review_product ON public.products FOR SELECT TO criticpick_vendor_executor USING(public.is_superadmin());
CREATE FUNCTION public.cp_decide_listing_v1(p_id uuid,p_decision text,p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); r cp_market.listing_reviews; admin boolean:=public.is_superadmin();
BEGIN
 IF actor IS NULL OR p_decision IS NULL OR p_decision NOT IN ('published','rejected','withdrawn') THEN RAISE EXCEPTION 'Invalid decision'; END IF;
 SELECT * INTO STRICT r FROM cp_market.listing_reviews WHERE id=p_id;
 IF p_decision='withdrawn' THEN
  IF admin IS DISTINCT FROM true AND (r.vendor_id<>actor OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true) THEN RAISE EXCEPTION 'Vendor required' USING ERRCODE='42501'; END IF;
 ELSIF admin IS DISTINCT FROM true OR r.vendor_id=actor THEN RAISE EXCEPTION 'Independent administrator required' USING ERRCODE='42501';
 END IF;
 IF p_decision='rejected' AND (p_note IS NULL OR length(btrim(p_note)) NOT BETWEEN 1 AND 500 OR p_note ~ '[[:cntrl:]]') THEN RAISE EXCEPTION 'Rejection reason required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cp_market:'||r.vendor_id::text,0));
 SELECT * INTO STRICT r FROM cp_market.listing_reviews WHERE id=p_id FOR UPDATE;
 IF r.state=p_decision THEN RETURN to_jsonb(r); END IF;
 IF r.state<>'submitted' AND NOT (p_decision='withdrawn' AND r.state='published') THEN RAISE EXCEPTION 'Review changed' USING ERRCODE='40001'; END IF;
 IF p_decision='published' AND (cp_market.public_product(r.product_id) IS NULL OR public.cp_catalog_vendor_access(r.vendor_id) IS DISTINCT FROM true
 OR NOT EXISTS(SELECT FROM cp_market.product_drafts d JOIN cp_market.vendor_access a USING(vendor_id,market_code)
 JOIN public.products p ON p.id=d.product_id AND p.vendor_id=d.vendor_id
 WHERE d.vendor_id=r.vendor_id AND d.product_id=r.product_id AND d.market_code=r.market_code AND d.revision=r.revision AND d.available
 AND a.state='approved' AND a.updated_at=r.access_version)) THEN RAISE EXCEPTION 'Submission no longer eligible' USING ERRCODE='40001'; END IF;
 UPDATE cp_market.listing_reviews SET state=p_decision,
 reviewer=CASE WHEN p_decision='withdrawn' THEN reviewer ELSE actor END,
 decided_at=CASE WHEN p_decision='withdrawn' THEN decided_at ELSE clock_timestamp() END,
 withdrawn_by=CASE WHEN p_decision='withdrawn' THEN actor END,
 withdrawn_at=CASE WHEN p_decision='withdrawn' THEN clock_timestamp() END,
 reason=CASE WHEN p_decision='rejected' THEN btrim(p_note) ELSE reason END WHERE id=p_id RETURNING * INTO r;
 RETURN to_jsonb(r);
END $$;
GRANT CREATE ON SCHEMA public TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_listing_reviews_v1(uuid,integer,text) OWNER TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_submit_listing_v1(uuid,text,integer) OWNER TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_decide_listing_v1(uuid,text,text) OWNER TO criticpick_vendor_executor;
REVOKE CREATE ON SCHEMA public FROM criticpick_vendor_executor;
REVOKE ALL ON FUNCTION public.cp_listing_reviews_v1(uuid,integer,text),public.cp_submit_listing_v1(uuid,text,integer),public.cp_decide_listing_v1(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION public.cp_listing_reviews_v1(uuid,integer,text),public.cp_submit_listing_v1(uuid,text,integer),public.cp_decide_listing_v1(uuid,text,text) TO authenticated;
COMMIT;
