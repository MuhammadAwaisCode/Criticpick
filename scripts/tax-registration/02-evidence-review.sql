-- Requires tax-registration/01, market foundation and Supabase Storage.
BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_class WHERE oid='storage.objects'::regclass AND relrowsecurity)
 THEN RAISE EXCEPTION 'Private Storage with RLS required'; END IF;
END $$;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 VALUES('vendor-tax-evidence','vendor-tax-evidence',false,3145728,ARRAY['application/pdf','image/jpeg','image/png']);
CREATE ROLE cp_tax_writer NOLOGIN NOINHERIT NOBYPASSRLS;
GRANT cp_tax_writer TO authenticator;
GRANT USAGE ON SCHEMA storage,public TO cp_tax_writer;
GRANT SELECT,INSERT ON storage.objects TO cp_tax_writer;
CREATE TABLE cp_market.tax_submissions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),vendor_id uuid NOT NULL,jurisdiction text NOT NULL,revision integer NOT NULL,
 sha256 text NOT NULL CHECK(sha256 COLLATE "C" ~ '^[0-9a-f]{64}$'),mime text NOT NULL CHECK(mime IN ('application/pdf','image/png','image/jpeg')),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 3145728),path text NOT NULL UNIQUE,state text NOT NULL CHECK(state IN ('reserved','submitted','verified','rejected')),
 scan_attempts integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),submitted_at timestamptz,reviewer uuid,reviewed_at timestamptz,reason text,
 FOREIGN KEY(vendor_id,jurisdiction,revision) REFERENCES cp_market.tax_registration_drafts ON DELETE RESTRICT,
 scanned_at timestamptz,
 CHECK(state='reserved' OR scanned_at IS NOT NULL),
 UNIQUE(vendor_id,jurisdiction,revision)
);
ALTER TABLE cp_market.tax_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cp_market.tax_submissions FROM PUBLIC,anon,authenticated,authenticator,service_role,cp_tax_writer;
GRANT SELECT,INSERT,UPDATE(scan_attempts,state,submitted_at,reviewer,reviewed_at,reason) ON cp_market.tax_submissions TO criticpick_vendor_executor;
CREATE POLICY tax_scope ON cp_market.tax_submissions TO criticpick_vendor_executor
 USING(vendor_id=criticpick_private.session_uid() OR public.is_superadmin())
 WITH CHECK(vendor_id=criticpick_private.session_uid() OR public.is_superadmin());
CREATE POLICY tax_review_read ON cp_market.tax_registration_drafts FOR SELECT TO criticpick_vendor_executor USING(public.is_superadmin());
CREATE FUNCTION public.cp_tax_reserve_v1(p_country text,p_revision integer,p_sha text,p_mime text,p_bytes integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); target uuid:=gen_random_uuid(); r cp_market.tax_submissions;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Vendor required' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cp_tax_upload:'||actor::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('cp_tax:'||actor::text||p_country,0));
 IF p_revision IS DISTINCT FROM (SELECT max(revision) FROM cp_market.tax_registration_drafts WHERE vendor_id=actor AND jurisdiction=p_country) THEN RAISE EXCEPTION 'Stale registration' USING ERRCODE='40001'; END IF;
 SELECT * INTO r FROM cp_market.tax_submissions WHERE vendor_id=actor AND jurisdiction=p_country AND revision=p_revision;
 IF FOUND THEN
  IF ROW(r.sha256,r.mime,r.bytes) IS DISTINCT FROM ROW(p_sha,p_mime,p_bytes) THEN RAISE EXCEPTION 'Save a new registration revision'; END IF;
  IF r.state='reserved' THEN
   IF r.scan_attempts>=4 OR r.created_at<now()-interval '1 day' THEN RAISE EXCEPTION 'Save a new revision to retry'; END IF;
   UPDATE cp_market.tax_submissions SET scan_attempts=scan_attempts+1 WHERE id=r.id;
  END IF;
 ELSE
  IF (SELECT count(*) FROM cp_market.tax_submissions WHERE vendor_id=actor AND created_at>=now()-interval '1 day')>=20 THEN RAISE EXCEPTION 'Daily upload limit reached'; END IF;
  INSERT INTO cp_market.tax_submissions(id,vendor_id,jurisdiction,revision,sha256,mime,bytes,path,state)
  VALUES(target,actor,p_country,p_revision,p_sha,p_mime,p_bytes,actor::text||'/'||target::text||'/'||p_sha,'reserved') RETURNING * INTO r;
 END IF;
 RETURN to_jsonb(r);
END $$;

-- Narrow internal existence checks for the immutable object and exact reservation.
CREATE FUNCTION public.cp_tax_writer_path(p_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT FROM cp_market.tax_submissions WHERE path=p_path AND state='reserved' AND created_at>now()-interval '1 day')
$$;
REVOKE ALL ON FUNCTION public.cp_tax_writer_path(text) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION public.cp_tax_writer_path(text) TO cp_tax_writer;
CREATE POLICY tax_writer_bound ON storage.objects AS RESTRICTIVE FOR ALL TO cp_tax_writer
 USING(bucket_id='vendor-tax-evidence' AND public.cp_tax_writer_path(name))
 WITH CHECK(bucket_id='vendor-tax-evidence' AND public.cp_tax_writer_path(name));
CREATE POLICY tax_writer_insert ON storage.objects FOR INSERT TO cp_tax_writer WITH CHECK(bucket_id='vendor-tax-evidence');
CREATE POLICY tax_writer_read ON storage.objects
 FOR SELECT TO cp_tax_writer
 USING(bucket_id='vendor-tax-evidence' AND public.cp_tax_writer_path(name));

CREATE POLICY tax_writer_no_update ON storage.objects
 AS RESTRICTIVE FOR UPDATE TO cp_tax_writer
 USING(false) WITH CHECK(false);

CREATE POLICY tax_writer_no_delete ON storage.objects
 AS RESTRICTIVE FOR DELETE TO cp_tax_writer
 USING(false);

CREATE POLICY tax_no_raw_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated,anon WITH CHECK(bucket_id<>'vendor-tax-evidence');
CREATE POLICY tax_no_raw_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated,anon USING(bucket_id<>'vendor-tax-evidence') WITH CHECK(bucket_id<>'vendor-tax-evidence');
CREATE POLICY tax_no_raw_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated,anon USING(bucket_id<>'vendor-tax-evidence');
CREATE FUNCTION public.cp_tax_reviewable_path(p_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT public.is_superadmin() IS TRUE AND EXISTS(SELECT FROM cp_market.tax_submissions WHERE path=p_path AND state<>'reserved' AND vendor_id<>criticpick_private.session_uid())
$$;
REVOKE ALL ON FUNCTION public.cp_tax_reviewable_path(text) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION public.cp_tax_reviewable_path(text) TO authenticated;
CREATE POLICY tax_anon_private ON storage.objects AS RESTRICTIVE FOR SELECT TO anon USING(bucket_id<>'vendor-tax-evidence');
CREATE POLICY tax_review_fence ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated USING(bucket_id<>'vendor-tax-evidence' OR public.cp_tax_reviewable_path(name));
CREATE POLICY tax_review_download ON storage.objects FOR SELECT TO authenticated USING(bucket_id='vendor-tax-evidence' AND public.cp_tax_reviewable_path(name));

CREATE FUNCTION cp_market.tax_object_exists(p_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT FROM storage.objects WHERE bucket_id='vendor-tax-evidence' AND name=p_path)
$$;
REVOKE ALL ON FUNCTION cp_market.tax_object_exists(text) FROM PUBLIC,authenticated,anon,service_role,authenticator;
GRANT EXECUTE ON FUNCTION cp_market.tax_object_exists(text) TO criticpick_vendor_executor;
CREATE FUNCTION public.cp_tax_confirm_scan_v1(
 p_id uuid,p_sha text,p_mime text,p_bytes integer
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 UPDATE cp_market.tax_submissions r
 SET scanned_at=coalesce(r.scanned_at,clock_timestamp())
 WHERE r.id=p_id AND r.state='reserved'
 AND r.created_at>now()-interval '1 day'
 AND r.sha256=p_sha AND r.mime=p_mime
 AND r.bytes=p_bytes
 AND cp_market.tax_object_exists(r.path);
 RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION public.cp_tax_confirm_scan_v1(uuid,text,text,integer)
 FROM PUBLIC,anon,authenticated,authenticator,service_role,cp_tax_writer;

GRANT EXECUTE ON FUNCTION public.cp_tax_confirm_scan_v1(uuid,text,text,integer)
 TO cp_tax_writer;

CREATE FUNCTION public.cp_tax_submit_v1(p_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); r cp_market.tax_submissions;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Vendor required' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT r FROM cp_market.tax_submissions WHERE id=p_id AND vendor_id=actor;
 PERFORM pg_advisory_xact_lock(hashtextextended('cp_tax:'||actor::text||r.jurisdiction,0));
 SELECT * INTO STRICT r FROM cp_market.tax_submissions WHERE id=p_id AND vendor_id=actor FOR UPDATE;
 IF r.state='submitted' THEN RETURN to_jsonb(r); END IF;
 IF r.state<>'reserved' OR r.scanned_at IS NULL OR r.revision<>(SELECT max(revision) FROM cp_market.tax_registration_drafts WHERE vendor_id=actor AND jurisdiction=r.jurisdiction)
 OR NOT cp_market.tax_object_exists(r.path) THEN RAISE EXCEPTION 'Evidence unavailable or stale'; END IF;
 UPDATE cp_market.tax_submissions SET state='submitted',submitted_at=now() WHERE id=p_id RETURNING * INTO r;
 RETURN to_jsonb(r);
END $$;
CREATE FUNCTION public.cp_tax_cases_v1(p_admin boolean,p_offset integer DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); result jsonb;
BEGIN
 IF actor IS NULL OR p_offset IS NULL OR p_offset<0 OR p_admin IS NULL OR
 (p_admin AND public.is_superadmin() IS DISTINCT FROM true) OR (NOT p_admin AND public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true)
 THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id),'[]') INTO result FROM (
 SELECT r.*,d.registration_number FROM cp_market.tax_submissions r JOIN cp_market.tax_registration_drafts d USING(vendor_id,jurisdiction,revision)
 WHERE CASE WHEN p_admin THEN r.state='submitted' AND r.vendor_id<>actor ELSE r.vendor_id=actor END ORDER BY r.created_at DESC,r.id LIMIT 50 OFFSET p_offset) q;
 RETURN result;
END $$;
CREATE FUNCTION public.cp_tax_decide_v1(p_id uuid,p_sha text,p_decision text,p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); r cp_market.tax_submissions;
BEGIN
 IF actor IS NULL OR public.is_superadmin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT r FROM cp_market.tax_submissions WHERE id=p_id AND vendor_id<>actor;
 PERFORM pg_advisory_xact_lock(hashtextextended('cp_tax:'||r.vendor_id::text||r.jurisdiction,0));
 SELECT * INTO STRICT r FROM cp_market.tax_submissions WHERE id=p_id AND vendor_id<>actor FOR UPDATE;
 IF p_decision IS NULL OR p_decision NOT IN ('verified','rejected') OR r.sha256 IS DISTINCT FROM p_sha
 OR p_decision='rejected' AND (p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 OR p_reason ~ '[[:cntrl:]]') THEN RAISE EXCEPTION 'Invalid decision'; END IF;
 IF r.state=p_decision AND r.reviewer=actor THEN RETURN to_jsonb(r); END IF;
 IF r.state<>'submitted' OR (p_decision='verified' AND (NOT cp_market.tax_object_exists(r.path) OR public.cp_catalog_vendor_access(r.vendor_id) IS DISTINCT FROM true OR
 r.revision<>(SELECT max(revision) FROM cp_market.tax_registration_drafts WHERE vendor_id=r.vendor_id AND jurisdiction=r.jurisdiction))) THEN RAISE EXCEPTION 'Registration changed' USING ERRCODE='40001'; END IF;
 UPDATE cp_market.tax_submissions SET state=p_decision,reviewer=actor,reviewed_at=now(),reason=CASE WHEN p_decision='rejected' THEN btrim(p_reason) END WHERE id=p_id RETURNING * INTO r;
 RETURN to_jsonb(r);
END $$;
GRANT CREATE ON SCHEMA public TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_tax_reserve_v1(text,integer,text,text,integer) OWNER TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_tax_submit_v1(uuid) OWNER TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_tax_cases_v1(boolean,integer) OWNER TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_tax_decide_v1(uuid,text,text,text) OWNER TO criticpick_vendor_executor;
REVOKE CREATE ON SCHEMA public FROM criticpick_vendor_executor;
REVOKE ALL ON FUNCTION public.cp_tax_reserve_v1(text,integer,text,text,integer),public.cp_tax_submit_v1(uuid),public.cp_tax_cases_v1(boolean,integer),public.cp_tax_decide_v1(uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION public.cp_tax_reserve_v1(text,integer,text,text,integer),public.cp_tax_submit_v1(uuid),public.cp_tax_cases_v1(boolean,integer),public.cp_tax_decide_v1(uuid,text,text,text) TO authenticated;
COMMIT;
