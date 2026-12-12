-- Private, versioned, unsubmitted tax registration drafts. No identity or KYC writes.
BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';
CREATE TABLE cp_market.tax_registration_drafts(
 vendor_id uuid NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
 jurisdiction text NOT NULL CHECK(jurisdiction IN ('PK','GB','US','AE','SA','AU','CA','RU','AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE')),
 registration_number varchar(64) NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(vendor_id,jurisdiction,revision)
);
ALTER TABLE cp_market.tax_registration_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cp_market.tax_registration_drafts FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT SELECT,INSERT ON cp_market.tax_registration_drafts TO criticpick_vendor_executor;
CREATE POLICY owned_registration ON cp_market.tax_registration_drafts TO criticpick_vendor_executor
 USING(vendor_id=criticpick_private.session_uid()) WITH CHECK(vendor_id=criticpick_private.session_uid());
CREATE FUNCTION public.cp_tax_drafts_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); rows jsonb;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY jurisdiction),'[]') INTO rows FROM
 (SELECT DISTINCT ON(jurisdiction) jurisdiction,registration_number,revision FROM cp_market.tax_registration_drafts
 WHERE vendor_id=actor ORDER BY jurisdiction,revision DESC) d;
 RETURN jsonb_build_object('vendor_id',actor,'drafts',rows);
END $$;
CREATE FUNCTION public.cp_save_tax_draft_v1(p_jurisdiction text,p_number text,p_revision integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); current_revision integer;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 IF p_jurisdiction IS NULL OR length(p_jurisdiction)<>2 OR p_number IS NULL OR p_number COLLATE "C" !~ '^[A-Za-z0-9][A-Za-z0-9 ./-]{0,63}$'
 OR p_number<>btrim(p_number) OR p_revision IS NULL OR p_revision<0 THEN RAISE EXCEPTION 'Invalid tax draft'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cp_tax:'||actor::text||p_jurisdiction,0));
 SELECT coalesce(max(revision),0) INTO current_revision FROM cp_market.tax_registration_drafts WHERE vendor_id=actor AND jurisdiction=p_jurisdiction;
 IF p_revision<>current_revision THEN RAISE EXCEPTION 'Stale tax revision' USING ERRCODE='40001'; END IF;
 INSERT INTO cp_market.tax_registration_drafts(vendor_id,jurisdiction,registration_number,revision)
 VALUES(actor,p_jurisdiction,p_number,current_revision+1);
 RETURN public.cp_tax_drafts_v1();
END $$;
GRANT CREATE ON SCHEMA public TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_tax_drafts_v1() OWNER TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_save_tax_draft_v1(text,text,integer) OWNER TO criticpick_vendor_executor;
REVOKE CREATE ON SCHEMA public FROM criticpick_vendor_executor;
REVOKE ALL ON FUNCTION public.cp_tax_drafts_v1(),public.cp_save_tax_draft_v1(text,text,integer) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION public.cp_tax_drafts_v1(),public.cp_save_tax_draft_v1(text,text,integer) TO authenticated;
COMMIT;
