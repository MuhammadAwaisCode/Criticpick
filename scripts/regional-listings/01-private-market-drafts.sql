-- Private listing preparation only. Requires the installed cp_market foundation.
BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_class WHERE oid='public.products'::regclass AND relrowsecurity)
 OR EXISTS(SELECT FROM pg_roles WHERE rolname='criticpick_vendor_executor' AND (rolsuper OR rolbypassrls OR rolcanlogin))
 THEN RAISE EXCEPTION 'Review production product RLS and executor configuration'; END IF;
END $$;
CREATE TABLE cp_market.product_drafts (
 product_id uuid NOT NULL,
 vendor_id uuid NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
 market_code text NOT NULL REFERENCES cp_market.markets(code) ON DELETE RESTRICT CHECK(market_code<>'PK'),
 price numeric(10,2) NOT NULL CHECK(price>0 AND price<=99999999.99),
 available boolean NOT NULL, revision integer NOT NULL CHECK(revision>0),
 PRIMARY KEY(product_id,vendor_id,market_code),
 CONSTRAINT product_drafts_product_owner_fkey
  FOREIGN KEY(product_id,vendor_id) REFERENCES public.products(id,vendor_id) ON DELETE RESTRICT
);
ALTER TABLE cp_market.product_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cp_market.product_drafts FROM PUBLIC,anon,authenticated,authenticator,service_role;
GRANT SELECT,INSERT,UPDATE ON cp_market.product_drafts TO criticpick_vendor_executor;
CREATE POLICY owned_draft ON cp_market.product_drafts TO criticpick_vendor_executor
 USING(vendor_id=criticpick_private.session_uid()) WITH CHECK(vendor_id=criticpick_private.session_uid());
GRANT SELECT(id,vendor_id,currency) ON public.products TO criticpick_vendor_executor;
CREATE POLICY owned_product_for_regional_drafts ON public.products FOR SELECT TO criticpick_vendor_executor
 USING(vendor_id=criticpick_private.session_uid() AND currency='PKR' AND public.cp_catalog_vendor_access(vendor_id));

CREATE FUNCTION public.cp_regional_drafts_v1(p_product uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); result jsonb;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true
 OR NOT EXISTS(SELECT FROM public.products WHERE id=p_product AND vendor_id=actor AND currency='PKR')
 THEN RAISE EXCEPTION 'Product unavailable' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('market',m.code,'currency',m.currency,'price',d.price::text,
 'available',coalesce(d.available,false),'revision',coalesce(d.revision,0)) ORDER BY m.code),'[]') INTO result
 FROM cp_market.vendor_access a JOIN cp_market.markets m ON m.code=a.market_code
 LEFT JOIN cp_market.product_drafts d ON d.vendor_id=a.vendor_id AND d.product_id=p_product AND d.market_code=m.code
 WHERE a.vendor_id=actor AND a.state='approved' AND m.code<>'PK';
 RETURN jsonb_build_object('vendor_id',actor,'product_id',p_product,'markets',result);
END $$;

CREATE FUNCTION public.cp_save_regional_draft_v1(p_product uuid,p_market text,p_revision integer,p_price text,p_available boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); next_revision integer;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true
 OR NOT EXISTS(SELECT FROM public.products WHERE id=p_product AND vendor_id=actor AND currency='PKR')
 THEN RAISE EXCEPTION 'Product unavailable' USING ERRCODE='42501'; END IF;
 IF p_price IS NULL OR p_price COLLATE "C" !~ '^[0-9]{1,8}([.][0-9]{1,2})?$' OR p_price::numeric<=0
 OR p_revision IS NULL OR p_revision<0 OR p_available IS NULL OR p_market IS NULL OR p_market='PK' THEN RAISE EXCEPTION 'Invalid listing draft'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cp_market:'||actor::text,0));
 IF NOT EXISTS(SELECT FROM cp_market.vendor_access WHERE vendor_id=actor AND market_code=p_market AND state='approved')
 THEN RAISE EXCEPTION 'Approved market required' USING ERRCODE='42501'; END IF;
 IF p_revision=0 THEN
  INSERT INTO cp_market.product_drafts VALUES(p_product,actor,p_market,p_price::numeric,p_available,1)
  ON CONFLICT DO NOTHING RETURNING revision INTO next_revision;
 ELSE
  UPDATE cp_market.product_drafts SET price=p_price::numeric,available=p_available,revision=revision+1
  WHERE product_id=p_product AND vendor_id=actor AND market_code=p_market AND revision=p_revision RETURNING revision INTO next_revision;
 END IF;
 IF next_revision IS NULL THEN RAISE EXCEPTION 'Stale listing revision' USING ERRCODE='40001'; END IF;
 RETURN public.cp_regional_drafts_v1(p_product);
END $$;
GRANT CREATE ON SCHEMA public TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_regional_drafts_v1(uuid) OWNER TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_save_regional_draft_v1(uuid,text,integer,text,boolean) OWNER TO criticpick_vendor_executor;
REVOKE CREATE ON SCHEMA public FROM criticpick_vendor_executor;
REVOKE ALL ON FUNCTION public.cp_regional_drafts_v1(uuid),public.cp_save_regional_draft_v1(uuid,text,integer,text,boolean) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION public.cp_regional_drafts_v1(uuid),public.cp_save_regional_draft_v1(uuid,text,integer,text,boolean) TO authenticated;
COMMIT;
