-- CRITICPICK: Phase 01, market access and localization foundation.
-- Production DDL: review and back up first. No checkout, payment, product or warehouse changes.
BEGIN;
SET LOCAL search_path TO pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $$ BEGIN
  IF current_user <> 'postgres' OR to_regnamespace('cp_market') IS NOT NULL
    OR NOT pg_has_role(current_user,'criticpick_vendor_executor','SET')
    OR NOT has_schema_privilege(current_user,'public','CREATE WITH GRANT OPTION')
    OR has_schema_privilege('criticpick_vendor_executor','public','CREATE')
    OR NOT has_schema_privilege('criticpick_vendor_executor','criticpick_private','USAGE')
    OR NOT has_function_privilege('criticpick_vendor_executor','criticpick_private.session_uid()','EXECUTE')
    OR NOT has_function_privilege('criticpick_vendor_executor','public.cp_catalog_vendor_access(uuid)','EXECUTE')
    OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='public.is_superadmin()'::regprocedure AND prosecdef AND proowner='postgres'::regrole)
    OR (SELECT count(*) FROM public.currencies WHERE is_active AND code IN ('PKR','GBP','EUR','USD','AED','SAR','AUD','CAD','RUB'))<>9
  THEN RAISE EXCEPTION 'Market migration preconditions failed'; END IF;
END $$;
CREATE SCHEMA cp_market AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA cp_market FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT USAGE ON SCHEMA cp_market TO criticpick_vendor_executor;
CREATE TABLE cp_market.markets (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z]{2}$'),
  name text NOT NULL,
  currency text NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  commerce_enabled boolean NOT NULL DEFAULT false CHECK (commerce_enabled IS FALSE)
);
INSERT INTO cp_market.markets(code,name,currency) VALUES
 ('PK','Pakistan','PKR'),('GB','United Kingdom','GBP'),('EU','European Union','EUR'),
 ('US','United States','USD'),('AE','United Arab Emirates','AED'),('SA','Saudi Arabia','SAR'),
 ('AU','Australia','AUD'),('CA','Canada','CAD'),('RU','Russia','RUB');
CREATE TABLE cp_market.vendor_access (
  vendor_id uuid NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
  market_code text NOT NULL REFERENCES cp_market.markets(code) ON DELETE RESTRICT,
  state text NOT NULL CHECK (state IN ('requested','approved','rejected','withdrawn','suspended')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(vendor_id,market_code)
);
CREATE TABLE cp_market.vendor_preferences (
  vendor_id uuid PRIMARY KEY REFERENCES public.vendors(id) ON DELETE RESTRICT,
  primary_market text NOT NULL REFERENCES cp_market.markets(code) ON DELETE RESTRICT,
  revision integer NOT NULL CHECK (revision>0)
);
CREATE TABLE cp_market.review_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL,
  market_code text NOT NULL,
  actor_id uuid NOT NULL,
  previous_state text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approved','rejected','suspended')),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500 AND reason !~ '[[:cntrl:]]'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(vendor_id,market_code) REFERENCES cp_market.vendor_access(vendor_id,market_code) ON DELETE RESTRICT
);
ALTER TABLE cp_market.markets ENABLE ROW LEVEL SECURITY;
ALTER TABLE cp_market.vendor_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE cp_market.vendor_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE cp_market.review_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cp_market FROM PUBLIC,anon,authenticated,service_role,authenticator,criticpick_vendor_executor;
GRANT SELECT ON cp_market.markets TO criticpick_vendor_executor;
GRANT SELECT,INSERT,UPDATE ON cp_market.vendor_access,cp_market.vendor_preferences TO criticpick_vendor_executor;
GRANT INSERT ON cp_market.review_events TO criticpick_vendor_executor;
-- Existing MFA-aware boolean helper; no Auth table grants.
GRANT EXECUTE ON FUNCTION public.is_superadmin() TO criticpick_vendor_executor;
CREATE POLICY cp_market_catalog_read ON cp_market.markets FOR SELECT TO criticpick_vendor_executor USING (true);
CREATE POLICY cp_market_access_scope ON cp_market.vendor_access FOR ALL TO criticpick_vendor_executor
 USING (vendor_id=(SELECT criticpick_private.session_uid()) OR (SELECT public.is_superadmin()))
 WITH CHECK (vendor_id=(SELECT criticpick_private.session_uid()) OR (SELECT public.is_superadmin()));
CREATE POLICY cp_market_preference_scope ON cp_market.vendor_preferences FOR ALL TO criticpick_vendor_executor
 USING (vendor_id=(SELECT criticpick_private.session_uid()) OR (SELECT public.is_superadmin()))
 WITH CHECK (vendor_id=(SELECT criticpick_private.session_uid()) OR (SELECT public.is_superadmin()));
CREATE POLICY cp_market_admin_event ON cp_market.review_events FOR INSERT TO criticpick_vendor_executor
 WITH CHECK ((SELECT public.is_superadmin()) AND actor_id=(SELECT criticpick_private.session_uid()));

CREATE FUNCTION public.cp_vendor_market_settings_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); preferred text; rev integer; result jsonb;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'Active vendor required' USING ERRCODE='42501'; END IF;
 SELECT primary_market,revision INTO preferred,rev FROM cp_market.vendor_preferences WHERE vendor_id=actor;
 preferred:=coalesce(preferred,'PK');
 IF preferred<>'PK' AND NOT EXISTS(SELECT 1 FROM cp_market.vendor_access WHERE vendor_id=actor AND market_code=preferred AND state='approved') THEN preferred:='PK'; END IF;
 SELECT jsonb_agg(jsonb_build_object('code',m.code,'name',m.name,'currency',m.currency,
   'state',coalesce(a.state,'not_requested'),'commerceEnabled',m.commerce_enabled) ORDER BY m.code)
 INTO result FROM cp_market.markets m LEFT JOIN cp_market.vendor_access a ON a.market_code=m.code AND a.vendor_id=actor;
 RETURN jsonb_build_object('primaryMarket',preferred,'primaryCurrency',(SELECT currency FROM cp_market.markets WHERE code=preferred),
   'revision',coalesce(rev,0),'markets',result);
END $$;

-- Idempotent single-market request/withdrawal; expected state prevents stale changes.
CREATE FUNCTION public.cp_vendor_market_request_v1(p_market text,p_expected_state text,p_request boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); current_state text; next_state text;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Active vendor required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_expected_state IS NULL OR NOT EXISTS(SELECT 1 FROM cp_market.markets WHERE code=p_market) THEN RAISE EXCEPTION 'Invalid market request' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cp_market:'||actor::text,0));
 SELECT state INTO current_state FROM cp_market.vendor_access WHERE vendor_id=actor AND market_code=p_market;
 current_state:=coalesce(current_state,'not_requested');
 IF current_state IS DISTINCT FROM p_expected_state THEN RAISE EXCEPTION 'Market status changed; reload' USING ERRCODE='40001'; END IF;
 IF p_request AND current_state IN ('requested','approved') THEN RETURN public.cp_vendor_market_settings_v1(); END IF;
 IF NOT p_request AND current_state IN ('not_requested','withdrawn') THEN RETURN public.cp_vendor_market_settings_v1(); END IF;
 IF current_state='suspended' THEN RAISE EXCEPTION 'Market access suspended' USING ERRCODE='42501'; END IF;
 next_state:=CASE WHEN p_request THEN 'requested' ELSE 'withdrawn' END;
 INSERT INTO cp_market.vendor_access(vendor_id,market_code,state) VALUES(actor,p_market,next_state)
 ON CONFLICT(vendor_id,market_code) DO UPDATE SET state=excluded.state,updated_at=now();
 IF next_state='withdrawn' AND p_market<>'PK' THEN
   UPDATE cp_market.vendor_preferences SET primary_market='PK',revision=revision+1 WHERE vendor_id=actor AND primary_market=p_market;
 END IF;
 RETURN public.cp_vendor_market_settings_v1();
END $$;

-- Preference only; does not change a product price, payment or payout currency.
CREATE FUNCTION public.cp_vendor_primary_market_v1(p_market text,p_revision integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); saved integer;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Active vendor required' USING ERRCODE='42501'; END IF;
 IF p_revision IS NULL OR p_revision<0 OR p_revision>=2147483647 OR NOT EXISTS(SELECT 1 FROM cp_market.markets WHERE code=p_market) THEN RAISE EXCEPTION 'Invalid preference' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cp_market:'||actor::text,0));
 IF p_market<>'PK' AND NOT EXISTS(SELECT 1 FROM cp_market.vendor_access WHERE vendor_id=actor AND market_code=p_market AND state='approved') THEN RAISE EXCEPTION 'Market approval required' USING ERRCODE='42501'; END IF;
 IF p_revision=0 THEN
   INSERT INTO cp_market.vendor_preferences(vendor_id,primary_market,revision) VALUES(actor,p_market,1) ON CONFLICT(vendor_id) DO NOTHING RETURNING revision INTO saved;
 ELSE
   UPDATE cp_market.vendor_preferences SET primary_market=p_market,revision=revision+1 WHERE vendor_id=actor AND revision=p_revision RETURNING revision INTO saved;
 END IF;
 IF saved IS NULL THEN RAISE EXCEPTION 'Preference changed; reload' USING ERRCODE='40001'; END IF;
 RETURN public.cp_vendor_market_settings_v1();
END $$;

-- Admin approval authorizes preparation only. All market commerce flags remain false.
CREATE FUNCTION public.cp_admin_market_review_v1(p_vendor uuid,p_market text,p_expected_state text,p_decision text,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); current_state text;
BEGIN
 IF actor IS NULL OR public.is_superadmin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'MFA administrator required' USING ERRCODE='42501'; END IF;
 IF p_vendor IS NULL OR actor=p_vendor OR p_expected_state IS NULL OR p_decision IS NULL OR p_decision NOT IN ('approved','rejected','suspended') OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 500 OR p_reason ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid review' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cp_market:'||p_vendor::text,0));
 SELECT state INTO current_state FROM cp_market.vendor_access WHERE vendor_id=p_vendor AND market_code=p_market FOR UPDATE;
 IF current_state IS NULL OR current_state IS DISTINCT FROM p_expected_state THEN RAISE EXCEPTION 'Request changed; reload' USING ERRCODE='40001'; END IF;
 IF NOT ((current_state='requested' AND p_decision IN ('approved','rejected')) OR (current_state='approved' AND p_decision='suspended') OR (current_state='suspended' AND p_decision='approved')) THEN RAISE EXCEPTION 'Invalid transition' USING ERRCODE='22023'; END IF;
 IF p_decision='approved' AND public.cp_catalog_vendor_access(p_vendor) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Active vendor required' USING ERRCODE='42501'; END IF;
 UPDATE cp_market.vendor_access SET state=p_decision,updated_at=now() WHERE vendor_id=p_vendor AND market_code=p_market;
 INSERT INTO cp_market.review_events(vendor_id,market_code,actor_id,previous_state,decision,reason) VALUES(p_vendor,p_market,actor,current_state,p_decision,btrim(p_reason));
 IF p_decision='suspended' AND p_market<>'PK' THEN UPDATE cp_market.vendor_preferences SET primary_market='PK',revision=revision+1 WHERE vendor_id=p_vendor AND primary_market=p_market; END IF;
 RETURN jsonb_build_object('vendorId',p_vendor,'marketCode',p_market,'state',p_decision,'commerceEnabled',false);
END $$;

GRANT CREATE ON SCHEMA public TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_vendor_market_settings_v1() OWNER TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_vendor_market_request_v1(text,text,boolean) OWNER TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_vendor_primary_market_v1(text,integer) OWNER TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_admin_market_review_v1(uuid,text,text,text,text) OWNER TO criticpick_vendor_executor;
REVOKE CREATE ON SCHEMA public FROM criticpick_vendor_executor;
REVOKE ALL ON FUNCTION public.cp_vendor_market_settings_v1(),public.cp_vendor_market_request_v1(text,text,boolean),public.cp_vendor_primary_market_v1(text,integer),public.cp_admin_market_review_v1(uuid,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION public.cp_vendor_market_settings_v1(),public.cp_vendor_market_request_v1(text,text,boolean),public.cp_vendor_primary_market_v1(text,integer),public.cp_admin_market_review_v1(uuid,text,text,text,text) TO authenticated;
DO $$ DECLARE f oid; BEGIN
 IF has_schema_privilege('criticpick_vendor_executor','public','CREATE') OR has_schema_privilege('criticpick_vendor_executor','cp_market','CREATE') THEN RAISE EXCEPTION 'Unexpected CREATE permission'; END IF;
 IF (SELECT count(*) FROM cp_market.markets WHERE NOT commerce_enabled)<>9 THEN RAISE EXCEPTION 'Unexpected market readiness'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cp_market' AND c.relkind='r' AND NOT c.relrowsecurity) THEN RAISE EXCEPTION 'Missing RLS'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles r CROSS JOIN pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE r.rolname IN ('anon','authenticated','service_role','authenticator','cp_store_asset_writer') AND n.nspname='cp_market' AND c.relkind='r' AND (has_schema_privilege(r.oid,n.oid,'USAGE') OR has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) THEN RAISE EXCEPTION 'Unexpected direct client access'; END IF;
 FOREACH f IN ARRAY ARRAY['public.cp_vendor_market_settings_v1()'::regprocedure::oid,'public.cp_vendor_market_request_v1(text,text,boolean)'::regprocedure::oid,'public.cp_vendor_primary_market_v1(text,integer)'::regprocedure::oid,'public.cp_admin_market_review_v1(uuid,text,text,text,text)'::regprocedure::oid] LOOP
   IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=f AND proowner='criticpick_vendor_executor'::regrole AND prosecdef) OR NOT has_function_privilege('authenticated',f,'EXECUTE') OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','service_role','authenticator','cp_store_asset_writer') AND has_function_privilege(oid,f,'EXECUTE')) OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=f AND a.grantee NOT IN ('authenticated'::regrole::oid,'criticpick_vendor_executor'::regrole::oid)) THEN RAISE EXCEPTION 'Unexpected RPC access'; END IF;
 END LOOP;
END $$;
COMMIT;
-- Recovery: disable new RPCs by revoking authenticated EXECUTE; retain records.
-- Do not delete existing products, settings, vendors, warehouses or tax records.
