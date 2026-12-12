-- CRITICPICK: Admin market request queue and review history.
-- Production DDL. Review and back up first. No market decisions or commerce activation.
BEGIN;
SET LOCAL search_path TO pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $$
BEGIN
 IF current_user <> 'postgres'
 OR NOT pg_has_role(current_user,'criticpick_vendor_executor','SET')
 OR NOT has_schema_privilege(current_user,'public','CREATE WITH GRANT OPTION')
 OR has_schema_privilege('criticpick_vendor_executor','public','CREATE')
 OR NOT has_function_privilege('criticpick_vendor_executor','public.is_superadmin()','EXECUTE')
 OR NOT has_function_privilege('criticpick_vendor_executor','criticpick_private.session_uid()','EXECUTE')
 OR NOT has_column_privilege('criticpick_vendor_executor','public.vendors','id','SELECT')
 OR NOT has_column_privilege('criticpick_vendor_executor','public.vendors','store_name','SELECT')
 OR NOT has_column_privilege('criticpick_vendor_executor','public.vendors','store_slug','SELECT')
 OR (SELECT count(*) FROM cp_market.markets WHERE NOT commerce_enabled) <> 9
 OR (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cp_market' AND c.relkind='r' AND c.relrowsecurity) <> 4
 THEN RAISE EXCEPTION 'Admin market read preconditions failed'; END IF;
END $$;
-- Read only the audit fields used by the admin interface. Existing INSERT policy remains.
GRANT SELECT (id,vendor_id,market_code,actor_id,previous_state,decision,reason,created_at)
 ON cp_market.review_events TO criticpick_vendor_executor;
CREATE POLICY cp_market_admin_event_read ON cp_market.review_events
 FOR SELECT TO criticpick_vendor_executor USING ((SELECT public.is_superadmin()));

CREATE FUNCTION public.cp_admin_market_queue_v1(p_state text DEFAULT 'requested',p_limit integer DEFAULT 50,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF criticpick_private.session_uid() IS NULL OR public.is_superadmin() IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'MFA administrator required' USING ERRCODE='42501'; END IF;
 IF p_state IS NULL OR p_state NOT IN ('requested','approved','rejected','withdrawn','suspended','all')
 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN
   RAISE EXCEPTION 'Invalid queue filter' USING ERRCODE='22023'; END IF;
 WITH page AS MATERIALIZED (
   SELECT a.vendor_id AS "vendorId",a.market_code AS "marketCode",m.name AS "marketName",m.currency,
     a.state,a.updated_at AS "updatedAt",v.store_name AS "storeName",v.store_slug AS "storeSlug",m.commerce_enabled AS "commerceEnabled"
   FROM cp_market.vendor_access a JOIN cp_market.markets m ON m.code=a.market_code
   LEFT JOIN public.vendors v ON v.id=a.vendor_id
   WHERE p_state='all' OR a.state=p_state
   ORDER BY a.updated_at DESC,a.vendor_id,a.market_code LIMIT p_limit+1 OFFSET p_offset
 ), visible AS (SELECT * FROM page ORDER BY "updatedAt" DESC,"vendorId","marketCode" LIMIT p_limit)
 SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x."updatedAt" DESC,x."vendorId",x."marketCode") FROM visible x),'[]'::jsonb),
 'hasMore',(SELECT count(*)>p_limit FROM page)) INTO result;
 RETURN result;
END $$;

CREATE FUNCTION public.cp_admin_market_history_v1(p_vendor uuid,p_market text,p_limit integer DEFAULT 50,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF criticpick_private.session_uid() IS NULL OR public.is_superadmin() IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'MFA administrator required' USING ERRCODE='42501'; END IF;
 IF p_vendor IS NULL OR p_market IS NULL OR NOT EXISTS(SELECT 1 FROM cp_market.markets WHERE code=p_market)
 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN
   RAISE EXCEPTION 'Invalid history filter' USING ERRCODE='22023'; END IF;
 WITH page AS MATERIALIZED (
   SELECT id,actor_id AS "actorId",previous_state AS "previousState",decision,reason,created_at AS "createdAt"
   FROM cp_market.review_events WHERE vendor_id=p_vendor AND market_code=p_market
   ORDER BY created_at DESC,id LIMIT p_limit+1 OFFSET p_offset
 ), visible AS (SELECT * FROM page ORDER BY "createdAt" DESC,id LIMIT p_limit)
 SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x."createdAt" DESC,x.id) FROM visible x),'[]'::jsonb),
 'hasMore',(SELECT count(*)>p_limit FROM page)) INTO result;
 RETURN result;
END $$;

GRANT CREATE ON SCHEMA public TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_admin_market_queue_v1(text,integer,integer) OWNER TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_admin_market_history_v1(uuid,text,integer,integer) OWNER TO criticpick_vendor_executor;
REVOKE CREATE ON SCHEMA public FROM criticpick_vendor_executor;
REVOKE ALL ON FUNCTION public.cp_admin_market_queue_v1(text,integer,integer),public.cp_admin_market_history_v1(uuid,text,integer,integer) FROM PUBLIC,anon,authenticated,service_role,authenticator,cp_store_asset_writer;
GRANT EXECUTE ON FUNCTION public.cp_admin_market_queue_v1(text,integer,integer),public.cp_admin_market_history_v1(uuid,text,integer,integer) TO authenticated;
DO $$ DECLARE f oid; BEGIN
 IF has_schema_privilege('criticpick_vendor_executor','public','CREATE') OR has_schema_privilege('criticpick_vendor_executor','cp_market','CREATE') THEN RAISE EXCEPTION 'Unexpected CREATE permission'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role','authenticator','cp_store_asset_writer') AND (has_schema_privilege(r.oid,'cp_market','USAGE') OR has_table_privilege(r.oid,'cp_market.review_events','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(r.oid,'cp_market.review_events','SELECT,INSERT,UPDATE,REFERENCES'))) THEN RAISE EXCEPTION 'Unexpected direct audit access'; END IF;
 FOREACH f IN ARRAY ARRAY['public.cp_admin_market_queue_v1(text,integer,integer)'::regprocedure::oid,'public.cp_admin_market_history_v1(uuid,text,integer,integer)'::regprocedure::oid] LOOP
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=f AND prosecdef AND proowner='criticpick_vendor_executor'::regrole) OR NOT has_function_privilege('authenticated',f,'EXECUTE') OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','service_role','authenticator','cp_store_asset_writer') AND has_function_privilege(oid,f,'EXECUTE')) OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=f AND a.grantee NOT IN ('authenticated'::regrole::oid,'criticpick_vendor_executor'::regrole::oid)) THEN RAISE EXCEPTION 'Unexpected RPC access'; END IF;
 END LOOP;
END $$;
COMMIT;
-- Recovery: revoke authenticated EXECUTE on the two new functions;
-- remove the two functions and cp_market_admin_event_read policy if necessary;
-- revoke the newly added column SELECT grants (retain existing INSERT grants and all records).
