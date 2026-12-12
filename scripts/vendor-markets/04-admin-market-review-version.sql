-- Apply after 03. Keep every vendor/market version distinct, even for
-- transactions started before the previous writer committed.
BEGIN;
SET LOCAL search_path TO pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $$ BEGIN
 IF current_user <> 'postgres' OR has_schema_privilege('criticpick_vendor_executor','public','CREATE')
 OR EXISTS (SELECT FROM pg_roles WHERE rolname='criticpick_vendor_executor'
            AND (rolsuper OR rolbypassrls OR rolcanlogin))
 OR EXISTS (SELECT FROM pg_class c WHERE c.relnamespace='cp_market'::regnamespace
            AND c.relkind='r' AND (NOT c.relrowsecurity OR c.relowner='criticpick_vendor_executor'::regrole))
 OR NOT EXISTS (SELECT FROM pg_proc WHERE oid='public.cp_admin_market_review_v1(uuid,text,text,text,text)'::regprocedure
 AND prosecdef AND proowner='criticpick_vendor_executor'::regrole)
 OR NOT has_function_privilege('authenticated','public.cp_admin_market_queue_v1(text,integer,integer)','EXECUTE')
 THEN RAISE EXCEPTION 'Unexpected market review configuration'; END IF;
END $$;

CREATE FUNCTION cp_market.advance_access_version() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO pg_catalog,pg_temp AS $$
BEGIN
 NEW.updated_at := greatest(clock_timestamp(), OLD.updated_at + interval '1 microsecond');
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION cp_market.advance_access_version() FROM PUBLIC,anon,authenticated,service_role,authenticator;
CREATE TRIGGER advance_access_version BEFORE UPDATE ON cp_market.vendor_access
FOR EACH ROW EXECUTE FUNCTION cp_market.advance_access_version();

CREATE FUNCTION public.cp_admin_market_review_v2(p_vendor uuid,p_market text,p_expected_state text,
 p_decision text,p_reason text,p_expected_updated_at timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $$
BEGIN
 IF criticpick_private.session_uid() IS NULL OR public.is_superadmin() IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'MFA administrator required' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cp_market:'||p_vendor::text,0));
 PERFORM 1 FROM cp_market.vendor_access WHERE vendor_id=p_vendor AND market_code=p_market
 AND updated_at=p_expected_updated_at AND state=p_expected_state FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request changed; reload' USING ERRCODE='40001'; END IF;
 RETURN public.cp_admin_market_review_v1(p_vendor,p_market,p_expected_state,p_decision,p_reason);
END $$;
GRANT CREATE ON SCHEMA public TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_admin_market_review_v2(uuid,text,text,text,text,timestamptz) OWNER TO criticpick_vendor_executor;
REVOKE CREATE ON SCHEMA public FROM criticpick_vendor_executor;
REVOKE ALL ON FUNCTION public.cp_admin_market_review_v2(uuid,text,text,text,text,timestamptz)
 FROM PUBLIC,anon,authenticated,service_role,authenticator,cp_store_asset_writer;
GRANT EXECUTE ON FUNCTION public.cp_admin_market_review_v2(uuid,text,text,text,text,timestamptz) TO authenticated;
-- The executor still owns and calls v1. Require every client to use versioned reviews.
REVOKE EXECUTE ON FUNCTION public.cp_admin_market_review_v1(uuid,text,text,text,text) FROM authenticated;
DO $$ DECLARE f oid := 'public.cp_admin_market_review_v2(uuid,text,text,text,text,timestamptz)'::regprocedure; BEGIN
 IF has_function_privilege('authenticated','public.cp_admin_market_review_v1(uuid,text,text,text,text)','EXECUTE')
 OR EXISTS (SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 WHERE p.oid=f AND a.grantee NOT IN ('authenticated'::regrole::oid,'criticpick_vendor_executor'::regrole::oid))
 OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticator','service_role','cp_store_asset_writer') AND has_function_privilege(oid,f,'EXECUTE'))
 THEN RAISE EXCEPTION 'Unexpected review grants'; END IF;
END $$;
COMMIT;
