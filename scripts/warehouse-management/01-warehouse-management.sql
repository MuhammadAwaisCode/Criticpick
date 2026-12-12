-- Apply once after the installed vendor market foundation. Owner review required.
BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';
CREATE ROLE cp_warehouse_executor NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT cp_warehouse_executor TO postgres;
CREATE SCHEMA cp_warehouse AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA cp_warehouse FROM PUBLIC, anon, authenticated, service_role, authenticator;
GRANT USAGE ON SCHEMA cp_warehouse, public, criticpick_private TO cp_warehouse_executor;
GRANT EXECUTE ON FUNCTION criticpick_private.session_uid(), public.cp_catalog_vendor_access(uuid) TO cp_warehouse_executor;

-- Existing dispatch identity and contact columns remain immutable to this executor.
CREATE TABLE cp_warehouse.preferences (
 vendor_id uuid PRIMARY KEY REFERENCES public.vendors(id) ON DELETE RESTRICT,
 primary_id uuid, revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
 FOREIGN KEY(primary_id,vendor_id) REFERENCES public.vendor_warehouses(id,vendor_id) ON DELETE RESTRICT
);
CREATE TABLE cp_warehouse.details (
 warehouse_id uuid PRIMARY KEY, vendor_id uuid NOT NULL,
 display_name varchar(150) NOT NULL, contact_name varchar(150) NOT NULL,
 contact_phone varchar(16) NOT NULL,
 requested_markets text[] NOT NULL DEFAULT '{}',
 FOREIGN KEY(warehouse_id,vendor_id) REFERENCES public.vendor_warehouses(id,vendor_id) ON DELETE RESTRICT
);
CREATE TABLE cp_warehouse.events (
 vendor_id uuid NOT NULL, revision integer NOT NULL, warehouse_id uuid NOT NULL,
 operation text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(vendor_id,revision),
 FOREIGN KEY(warehouse_id,vendor_id) REFERENCES public.vendor_warehouses(id,vendor_id) ON DELETE RESTRICT
);
ALTER TABLE cp_warehouse.preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE cp_warehouse.details ENABLE ROW LEVEL SECURITY;
ALTER TABLE cp_warehouse.events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cp_warehouse FROM PUBLIC, anon, authenticated, authenticator, service_role;
GRANT SELECT, INSERT, UPDATE ON cp_warehouse.preferences, cp_warehouse.details TO cp_warehouse_executor;
GRANT INSERT ON cp_warehouse.events TO cp_warehouse_executor;
CREATE POLICY owned ON cp_warehouse.preferences TO cp_warehouse_executor
 USING (vendor_id=criticpick_private.session_uid()) WITH CHECK (vendor_id=criticpick_private.session_uid());
CREATE POLICY owned ON cp_warehouse.details TO cp_warehouse_executor
 USING (vendor_id=criticpick_private.session_uid()) WITH CHECK (vendor_id=criticpick_private.session_uid());
CREATE POLICY owned ON cp_warehouse.events FOR INSERT TO cp_warehouse_executor
 WITH CHECK (vendor_id=criticpick_private.session_uid());
GRANT SELECT, INSERT(id,vendor_id,warehouse_name,contact_name,contact_phone,address_line_1,address_line_2,city,state,postal_code,country_code),
 UPDATE(is_active,updated_at) ON public.vendor_warehouses TO cp_warehouse_executor;
CREATE POLICY cp_warehouse_owned ON public.vendor_warehouses TO cp_warehouse_executor
 USING (vendor_id=criticpick_private.session_uid() AND public.cp_catalog_vendor_access(vendor_id))
 WITH CHECK (vendor_id=criticpick_private.session_uid() AND public.cp_catalog_vendor_access(vendor_id));

CREATE FUNCTION cp_warehouse.clean(value text, max_length integer, required boolean) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE v text:=nullif(btrim(value),'');
BEGIN
 IF (required AND v IS NULL) OR length(v)>max_length OR v ~ '[[:cntrl:]]' THEN
  RAISE EXCEPTION 'Invalid warehouse field' USING ERRCODE='22023';
 END IF;
 RETURN v;
END $$;
REVOKE ALL ON FUNCTION cp_warehouse.clean(text,integer,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cp_warehouse.clean(text,integer,boolean) TO cp_warehouse_executor;

CREATE VIEW cp_warehouse.directory WITH (security_invoker=true) AS
 SELECT w.id,w.vendor_id,coalesce(d.display_name,w.warehouse_name) AS warehouse_name,
 coalesce(d.contact_name,w.contact_name) AS contact_name,coalesce(d.contact_phone,w.contact_phone) AS contact_phone,
 w.address_line_1,w.address_line_2,w.city,w.state,w.postal_code,w.country_code,w.is_active,
 coalesce(d.requested_markets,'{}'::text[]) AS requested_markets
 FROM public.vendor_warehouses w LEFT JOIN cp_warehouse.details d ON d.warehouse_id=w.id AND d.vendor_id=w.vendor_id;
GRANT SELECT ON cp_warehouse.directory TO cp_warehouse_executor;

CREATE FUNCTION public.cp_warehouse_page_v1(p_offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); result jsonb;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 IF p_offset IS NULL OR p_offset<0 THEN RAISE EXCEPTION 'Invalid offset'; END IF;
 SELECT jsonb_build_object('vendor_id',actor,'revision',coalesce(p.revision,0),'primary_id',p.primary_id,
 'primary', (SELECT to_jsonb(w) FROM cp_warehouse.directory w WHERE w.id=p.primary_id AND w.vendor_id=actor AND w.is_active),
 'rows',(SELECT coalesce(jsonb_agg(to_jsonb(w) ORDER BY w.id),'[]') FROM
 (SELECT * FROM cp_warehouse.directory WHERE vendor_id=actor ORDER BY id LIMIT 50 OFFSET p_offset) w))
 INTO result FROM (SELECT actor AS id) a LEFT JOIN cp_warehouse.preferences p ON p.vendor_id=a.id;
 RETURN result;
END $$;

-- Writers lock the affected configuration/order before taking warehouse SHARE.
-- Retirement takes only the warehouse UPDATE lock and performs fresh, nonlocking
-- reads of dependencies. Reject snapshot isolation where those reads may be stale.
CREATE FUNCTION cp_warehouse.guard_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE targets uuid[]; target uuid;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE serialization_failure; END IF;
 CASE TG_TABLE_NAME
 WHEN 'cp_checkout_pricing_revisions' THEN
  IF NOT NEW.enabled THEN RETURN NEW; END IF;
  SELECT array_agg(DISTINCT warehouse_id ORDER BY warehouse_id) INTO targets
  FROM public.cp_checkout_product_terms WHERE revision_id=NEW.id;
 WHEN 'orders' THEN
  IF NEW.cancelled_at IS NOT NULL OR NEW.fulfilled_at IS NOT NULL THEN RETURN NEW; END IF;
  SELECT array_agg(DISTINCT warehouse_id ORDER BY warehouse_id) INTO targets
  FROM public.order_logistics_requests WHERE order_id=NEW.id AND status='requested';
 ELSE
  IF TG_TABLE_NAME='cp_checkout_product_terms' THEN
   PERFORM 1 FROM public.cp_checkout_pricing_revisions WHERE id=NEW.revision_id FOR SHARE;
  ELSIF TG_TABLE_NAME='order_logistics_requests' THEN
   IF TG_OP='UPDATE' AND NEW.warehouse_id=OLD.warehouse_id AND NEW.status='withdrawn' THEN RETURN NEW; END IF;
  ELSIF TG_TABLE_NAME='shipments' THEN
   IF TG_OP='UPDATE' AND NEW.warehouse_id=OLD.warehouse_id AND NEW.order_id=OLD.order_id
    AND NEW.status IN ('delivered','returned','cancelled') THEN RETURN NEW; END IF;
  ELSIF TG_TABLE_NAME='warehouse_courier_mappings' THEN
   IF TG_OP='UPDATE' AND NEW.warehouse_id=OLD.warehouse_id AND NOT NEW.is_active AND NEW.registration_status<>'pending' THEN RETURN NEW; END IF;
  END IF;
  targets:=ARRAY[NEW.warehouse_id];
 END CASE;
 FOREACH target IN ARRAY coalesce(targets,'{}') LOOP
  IF target IS NULL THEN CONTINUE; END IF;
  PERFORM 1 FROM public.vendor_warehouses WHERE id=target AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Warehouse unavailable' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION cp_warehouse.guard_assignment() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER warehouse_assignment AFTER INSERT OR UPDATE OF warehouse_id,order_id,status ON public.shipments FOR EACH ROW EXECUTE FUNCTION cp_warehouse.guard_assignment();
CREATE TRIGGER warehouse_assignment AFTER INSERT OR UPDATE OF warehouse_id,order_id,status ON public.order_logistics_requests FOR EACH ROW EXECUTE FUNCTION cp_warehouse.guard_assignment();
CREATE TRIGGER warehouse_assignment AFTER INSERT OR UPDATE OF warehouse_id,is_active,registration_status ON public.warehouse_courier_mappings FOR EACH ROW EXECUTE FUNCTION cp_warehouse.guard_assignment();
CREATE TRIGGER warehouse_assignment AFTER INSERT OR UPDATE OF warehouse_id,revision_id,product_id ON public.cp_checkout_product_terms FOR EACH ROW EXECUTE FUNCTION cp_warehouse.guard_assignment();
CREATE TRIGGER warehouse_revision AFTER UPDATE OF enabled ON public.cp_checkout_pricing_revisions FOR EACH ROW WHEN (NEW.enabled AND NOT OLD.enabled) EXECUTE FUNCTION cp_warehouse.guard_assignment();
CREATE TRIGGER warehouse_reopen AFTER UPDATE OF cancelled_at,fulfilled_at ON public.orders FOR EACH ROW WHEN (OLD.cancelled_at IS NOT NULL OR OLD.fulfilled_at IS NOT NULL) EXECUTE FUNCTION cp_warehouse.guard_assignment();

CREATE FUNCTION cp_warehouse.check_references(target uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE serialization_failure; END IF;
 PERFORM 1 FROM public.vendor_warehouses WHERE id=target AND vendor_id=criticpick_private.session_uid() FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT FROM public.shipments WHERE warehouse_id=target AND status NOT IN ('delivered','returned','cancelled'))
 OR EXISTS(SELECT FROM public.order_logistics_requests r JOIN public.orders o ON o.id=r.order_id
 WHERE r.warehouse_id=target AND r.status='requested' AND (r.request_kind<>'dispatch' OR (o.cancelled_at IS NULL AND o.fulfilled_at IS NULL)))
 OR EXISTS(SELECT FROM public.cp_checkout_product_terms t JOIN public.cp_checkout_pricing_revisions v ON v.id=t.revision_id WHERE t.warehouse_id=target AND v.enabled)
 OR EXISTS(SELECT FROM public.warehouse_courier_mappings WHERE warehouse_id=target AND (is_active OR registration_status='pending'))
 THEN RAISE EXCEPTION 'Warehouse in use' USING ERRCODE='55006'; END IF;
END $$;
REVOKE ALL ON FUNCTION cp_warehouse.check_references(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION cp_warehouse.check_references(uuid) TO cp_warehouse_executor;

CREATE FUNCTION public.cp_warehouse_change_v1(p_operation text,p_id uuid,p_revision integer,p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); pref cp_warehouse.preferences%ROWTYPE;
 w public.vendor_warehouses%ROWTYPE; receipt jsonb; allowed text[]; markets text[];
 n text; cn text; ph text; a1 text; a2 text; c text; st text; pc text; country text; changed boolean:=true;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_revision IS NULL OR p_revision<0 OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid request'; END IF;
 CASE p_operation
 WHEN 'register' THEN allowed:=ARRAY['warehouse_name','contact_name','contact_phone','address_line_1','address_line_2','city','state','postal_code','country_code'];
 WHEN 'edit' THEN allowed:=ARRAY['warehouse_name','contact_name','contact_phone','requested_markets'];
 WHEN 'activate','deactivate','primary' THEN allowed:=ARRAY[]::text[];
 ELSE RAISE EXCEPTION 'Unknown warehouse operation'; END CASE;
 IF (p_data-allowed) <> '{}'::jsonb OR EXISTS (SELECT FROM jsonb_each(p_data) e WHERE e.key<>'requested_markets' AND jsonb_typeof(e.value) NOT IN ('string','null')) THEN RAISE EXCEPTION 'Invalid warehouse fields'; END IF;
 IF p_operation IN ('register','edit') THEN
  n:=cp_warehouse.clean(p_data->>'warehouse_name',150,true); cn:=cp_warehouse.clean(p_data->>'contact_name',150,true);
  ph:=cp_warehouse.clean(p_data->>'contact_phone',16,true);
  IF ph COLLATE "C" !~ '^[+][1-9][0-9]{6,14}$' THEN RAISE EXCEPTION 'Invalid phone'; END IF;
 END IF;
 INSERT INTO cp_warehouse.preferences(vendor_id) VALUES(actor) ON CONFLICT DO NOTHING;
 SELECT * INTO STRICT pref FROM cp_warehouse.preferences WHERE vendor_id=actor FOR UPDATE;
 SELECT * INTO w FROM public.vendor_warehouses WHERE id=p_id AND vendor_id=actor;
 IF p_operation='register' THEN
  a1:=cp_warehouse.clean(p_data->>'address_line_1',255,true); a2:=cp_warehouse.clean(p_data->>'address_line_2',255,false);
  c:=cp_warehouse.clean(p_data->>'city',100,true); st:=cp_warehouse.clean(p_data->>'state',100,false); pc:=cp_warehouse.clean(p_data->>'postal_code',20,false);
  country:=cp_warehouse.clean(p_data->>'country_code',2,true);
  IF country NOT IN ('PK','GB','US','AE','SA','AU','CA','RU','AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE') THEN RAISE EXCEPTION 'Unsupported physical country'; END IF;
  IF w.id IS NOT NULL THEN
   IF ROW(n,cn,ph,a1,a2,c,st,pc,country) IS DISTINCT FROM ROW(w.warehouse_name::text,w.contact_name::text,w.contact_phone::text,w.address_line_1::text,w.address_line_2::text,w.city::text,w.state::text,w.postal_code::text,w.country_code) THEN RAISE EXCEPTION 'Request ID already used'; END IF;
   changed:=false;
  END IF;
 ELSIF w.id IS NULL THEN RAISE EXCEPTION 'Warehouse unavailable' USING ERRCODE='42501';
 END IF;
 IF changed THEN
  IF pref.revision<>p_revision THEN RAISE EXCEPTION 'Stale warehouse revision' USING ERRCODE='40001'; END IF;
  CASE p_operation
  WHEN 'register' THEN
   INSERT INTO public.vendor_warehouses(id,vendor_id,warehouse_name,contact_name,contact_phone,address_line_1,address_line_2,city,state,postal_code,country_code)
   VALUES(p_id,actor,n,cn,ph,a1,a2,c,st,pc,country);
  WHEN 'edit' THEN
   IF jsonb_typeof(p_data->'requested_markets') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Missing destinations'; END IF;
   SELECT coalesce(array_agg(value ORDER BY value),'{}') INTO markets FROM jsonb_array_elements_text(p_data->'requested_markets');
   IF cardinality(markets)>9 OR EXISTS(SELECT FROM unnest(markets) m GROUP BY m HAVING count(*)>1 OR m IS NULL OR m NOT IN ('PK','GB','EU','US','AE','SA','AU','CA','RU')) THEN RAISE EXCEPTION 'Invalid destinations'; END IF;
   INSERT INTO cp_warehouse.details VALUES(p_id,actor,n,cn,ph,markets)
   ON CONFLICT(warehouse_id) DO UPDATE SET display_name=excluded.display_name,contact_name=excluded.contact_name,contact_phone=excluded.contact_phone,requested_markets=excluded.requested_markets;
  WHEN 'activate','deactivate' THEN
   IF p_operation='deactivate' THEN
    PERFORM cp_warehouse.check_references(p_id);
   END IF;
   UPDATE public.vendor_warehouses SET is_active=(p_operation='activate'),updated_at=now() WHERE id=p_id AND vendor_id=actor;
   IF p_operation='deactivate' AND pref.primary_id=p_id THEN pref.primary_id:=NULL; END IF;
  WHEN 'primary' THEN
   IF NOT w.is_active THEN RAISE EXCEPTION 'Inactive warehouse'; END IF;
   pref.primary_id:=p_id;
  END CASE;
  UPDATE cp_warehouse.preferences SET primary_id=pref.primary_id,revision=revision+1 WHERE vendor_id=actor RETURNING * INTO pref;
  INSERT INTO cp_warehouse.events(vendor_id,revision,warehouse_id,operation) VALUES(actor,pref.revision,p_id,p_operation);
 END IF;
 SELECT to_jsonb(d) INTO STRICT receipt FROM cp_warehouse.directory d WHERE d.id=p_id AND d.vendor_id=actor;
 RETURN jsonb_build_object('vendor_id',actor,'warehouse',receipt,'primary_id',pref.primary_id,'revision',pref.revision,'operation',p_operation,'replayed',NOT changed);
END $$;
GRANT CREATE ON SCHEMA public TO cp_warehouse_executor;
ALTER FUNCTION public.cp_warehouse_page_v1(integer) OWNER TO cp_warehouse_executor;
ALTER FUNCTION public.cp_warehouse_change_v1(text,uuid,integer,jsonb) OWNER TO cp_warehouse_executor;
REVOKE CREATE ON SCHEMA public FROM cp_warehouse_executor;
REVOKE ALL ON FUNCTION public.cp_warehouse_page_v1(integer),public.cp_warehouse_change_v1(text,uuid,integer,jsonb) FROM PUBLIC,anon,authenticated,authenticator,service_role;
GRANT EXECUTE ON FUNCTION public.cp_warehouse_page_v1(integer),public.cp_warehouse_change_v1(text,uuid,integer,jsonb) TO authenticated;
COMMIT;
