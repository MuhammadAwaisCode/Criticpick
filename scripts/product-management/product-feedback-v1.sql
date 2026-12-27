BEGIN;
SET LOCAL lock_timeout = '5s';

-- Separate customer feedback from legacy reviews and regional listing reviews.
-- This migration intentionally fails if the established security contracts are absent.
DO $$
BEGIN
  IF to_regprocedure('public.cp_public_product_visible(uuid)') IS NULL
     OR to_regprocedure('public.cp_catalog_vendor_access(uuid)') IS NULL
     OR to_regprocedure('public.cp_vendor_review_actor()') IS NULL THEN
    RAISE EXCEPTION 'Required Criticpick security functions missing';
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS cp_product_feedback;
REVOKE ALL ON SCHEMA cp_product_feedback FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE IF NOT EXISTS cp_product_feedback.feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  author_id uuid NOT NULL,
  source text NOT NULL CHECK (source IN ('customer','vendor','staff')),
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body text NOT NULL CHECK (char_length(body) BETWEEN 10 AND 2000),
  evidence text CHECK (char_length(evidence) BETWEEN 10 AND 500),
  state text NOT NULL DEFAULT 'pending_vendor' CHECK (state IN ('pending_vendor','pending_admin','published','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  vendor_decided_by uuid,
  vendor_decided_at timestamptz,
  admin_decided_by uuid,
  admin_decided_at timestamptz,
  published_at timestamptz,
  CHECK ((source = 'customer' AND evidence IS NULL) OR (source <> 'customer' AND evidence IS NOT NULL))
);
ALTER TABLE cp_product_feedback.feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE cp_product_feedback.feedback FROM PUBLIC, anon, authenticated, service_role;
CREATE UNIQUE INDEX IF NOT EXISTS feedback_customer_once ON cp_product_feedback.feedback(product_id,author_id) WHERE source='customer';
CREATE INDEX IF NOT EXISTS feedback_product_state ON cp_product_feedback.feedback(product_id,state,created_at DESC,id);
CREATE INDEX IF NOT EXISTS feedback_queue_state ON cp_product_feedback.feedback(state,created_at,id);
CREATE INDEX IF NOT EXISTS feedback_actor_created ON cp_product_feedback.feedback(author_id,created_at);

CREATE OR REPLACE FUNCTION cp_product_feedback.actor(p_role text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog,pg_temp
AS $$
DECLARE a uuid := auth.uid();
BEGIN
  IF a IS NULL OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Authenticated account required' USING ERRCODE='42501';
  END IF;
  IF p_role='admin' THEN
    IF public.cp_vendor_review_actor() IS DISTINCT FROM a THEN
      RAISE EXCEPTION 'Authorized administrator with MFA required' USING ERRCODE='42501';
    END IF;
  ELSIF p_role='vendor' THEN
    IF public.cp_catalog_vendor_access(a) IS DISTINCT FROM TRUE THEN
      RAISE EXCEPTION 'Authorized vendor required' USING ERRCODE='42501';
    END IF;
  ELSIF p_role='customer' THEN
    IF NOT EXISTS (
      SELECT 1 FROM auth.users u
      JOIN public.profiles p ON p.id=u.id
      JOIN public.user_roles ur ON ur.user_id=u.id
      JOIN public.roles r ON r.id=ur.role_id
      WHERE u.id=a AND u.email_confirmed_at IS NOT NULL AND p.status='active' AND r.name='customer'
    ) THEN RAISE EXCEPTION 'Active customer account required' USING ERRCODE='42501'; END IF;
  ELSE RAISE EXCEPTION 'Invalid review role' USING ERRCODE='22023';
  END IF;
  RETURN a;
END $$;
REVOKE ALL ON FUNCTION cp_product_feedback.actor(text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.cp_product_feedback_public_v1(p_product uuid,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog,pg_temp
AS $$
DECLARE v_count bigint; v_rating numeric; v_reviews jsonb;
BEGIN
  IF p_offset IS NULL OR p_offset<0 OR p_offset>10000 OR NOT EXISTS (
    SELECT 1 FROM public.products p WHERE p.id=p_product AND p.vendor_id IS NOT NULL AND p.currency='PKR' AND public.cp_public_product_visible(p.id)
  ) THEN RAISE EXCEPTION 'Public product required' USING ERRCODE='22023'; END IF;
  SELECT count(*),round(avg(rating),1) INTO v_count,v_rating FROM cp_product_feedback.feedback
  WHERE product_id=p_product AND state='published';
  SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.published_at DESC,q.id),'[]'::jsonb) INTO v_reviews FROM (
    SELECT id,display_name,rating,body,source,published_at FROM cp_product_feedback.feedback
    WHERE product_id=p_product AND state='published'
    ORDER BY published_at DESC,id OFFSET p_offset LIMIT 20
  ) q;
  RETURN jsonb_build_object('product_id',p_product,'count',v_count,'average',v_rating,'reviews',v_reviews);
END $$;

CREATE OR REPLACE FUNCTION public.cp_product_feedback_submit_v1(
  p_product uuid,p_rating integer,p_body text,p_display_name text,p_role text DEFAULT 'customer',p_evidence text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp
AS $$
DECLARE a uuid:=cp_product_feedback.actor(p_role); v_owner uuid; v_id uuid; v_source text;
BEGIN
  IF p_rating IS NULL OR p_rating NOT BETWEEN 1 AND 5
     OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 10 AND 2000
     OR p_display_name IS NULL OR char_length(btrim(p_display_name)) NOT BETWEEN 1 AND 80
     OR (p_role='customer' AND p_evidence IS NOT NULL)
     OR (p_role<>'customer' AND (p_evidence IS NULL OR char_length(btrim(p_evidence)) NOT BETWEEN 10 AND 500))
  THEN RAISE EXCEPTION 'Invalid feedback' USING ERRCODE='22023'; END IF;
  SELECT vendor_id INTO v_owner FROM public.products p
  WHERE p.id=p_product AND p.currency='PKR' AND public.cp_public_product_visible(p.id)
  FOR NO KEY UPDATE;
  IF v_owner IS NULL OR (p_role='vendor' AND v_owner<>a) OR (p_role='customer' AND v_owner=a) THEN
    RAISE EXCEPTION 'Eligible product required' USING ERRCODE='42501';
  END IF;
  -- Per-account moderation spam bound, serialized even across products.
  PERFORM pg_advisory_xact_lock(hashtextextended('cp-feedback:'||a::text,0));
  IF (SELECT count(*) FROM cp_product_feedback.feedback WHERE author_id=a AND created_at>now()-interval '1 day')>=20 THEN
    RAISE EXCEPTION 'Daily feedback limit reached' USING ERRCODE='22023';
  END IF;
  v_source:=CASE WHEN p_role='admin' THEN 'staff' ELSE p_role END;
  INSERT INTO cp_product_feedback.feedback(product_id,author_id,source,display_name,rating,body,evidence)
  VALUES(p_product,a,v_source,btrim(p_display_name),p_rating,btrim(p_body),btrim(p_evidence)) RETURNING id INTO v_id;
  RETURN jsonb_build_object('id',v_id,'product_id',p_product,'state','pending_vendor');
END $$;

CREATE OR REPLACE FUNCTION public.cp_product_feedback_queue_v1(p_role text,p_after uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog,pg_temp
AS $$
DECLARE a uuid:=cp_product_feedback.actor(p_role);
BEGIN
  IF p_role NOT IN ('vendor','admin') THEN RAISE EXCEPTION 'Moderator required' USING ERRCODE='42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.id),'[]'::jsonb) FROM (
    SELECT f.id,f.product_id,p.title AS product_title,f.display_name,f.rating,f.body,f.source,f.state,f.evidence,f.created_at
    FROM cp_product_feedback.feedback f JOIN public.products p ON p.id=f.product_id
    WHERE (p_after IS NULL OR f.id>p_after) AND
      ((p_role='vendor' AND p.vendor_id=a AND f.state='pending_vendor') OR (p_role='admin' AND f.state='pending_admin'))
    ORDER BY f.id LIMIT 51
  ) q);
END $$;

CREATE OR REPLACE FUNCTION public.cp_product_feedback_decide_v1(p_id uuid,p_role text,p_approve boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp
AS $$
DECLARE a uuid:=cp_product_feedback.actor(p_role); r cp_product_feedback.feedback%ROWTYPE; v_owner uuid; v_state text;
BEGIN
  IF p_role NOT IN ('vendor','admin') OR p_approve IS NULL THEN RAISE EXCEPTION 'Moderator decision required' USING ERRCODE='42501'; END IF;
  SELECT * INTO r FROM cp_product_feedback.feedback WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Feedback unavailable' USING ERRCODE='42501'; END IF;
  SELECT vendor_id INTO v_owner FROM public.products p WHERE p.id=r.product_id FOR NO KEY UPDATE;
  IF p_role='vendor' THEN
    IF v_owner IS DISTINCT FROM a OR r.state<>'pending_vendor' THEN RAISE EXCEPTION 'Vendor decision unavailable' USING ERRCODE='42501'; END IF;
    v_state:=CASE WHEN p_approve THEN 'pending_admin' ELSE 'rejected' END;
    UPDATE cp_product_feedback.feedback SET state=v_state,vendor_decided_by=a,vendor_decided_at=now() WHERE id=p_id;
  ELSE
    IF r.state<>'pending_admin' OR r.vendor_decided_by IS NULL OR r.vendor_decided_by=a THEN
      RAISE EXCEPTION 'Independent administrator decision required' USING ERRCODE='42501';
    END IF;
    IF p_approve AND NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id=r.product_id AND p.vendor_id=r.vendor_decided_by AND p.currency='PKR' AND public.cp_public_product_visible(p.id)) THEN
      RAISE EXCEPTION 'Product publication or ownership changed' USING ERRCODE='42501';
    END IF;
    v_state:=CASE WHEN p_approve THEN 'published' ELSE 'rejected' END;
    UPDATE cp_product_feedback.feedback SET state=v_state,admin_decided_by=a,admin_decided_at=now(),published_at=CASE WHEN p_approve THEN now() ELSE NULL END WHERE id=p_id;
  END IF;
  RETURN jsonb_build_object('id',p_id,'state',v_state);
END $$;

REVOKE ALL ON FUNCTION public.cp_product_feedback_public_v1(uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cp_product_feedback_public_v1(uuid,integer) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.cp_product_feedback_submit_v1(uuid,integer,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.cp_product_feedback_queue_v1(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.cp_product_feedback_decide_v1(uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cp_product_feedback_submit_v1(uuid,integer,text,text,text,text),
  public.cp_product_feedback_queue_v1(text,uuid),
  public.cp_product_feedback_decide_v1(uuid,text,boolean) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
