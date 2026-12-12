BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';
-- Require the installed v2 contract. Stop on incompatible return types or ownership.
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_proc WHERE oid='public.cp_vendor_store_settings_v2()'::regprocedure AND prosecdef AND prorettype='jsonb'::regtype AND NOT proretset)
 THEN RAISE EXCEPTION 'Review installed v2 settings reader'; END IF;
END $$;
CREATE UNIQUE INDEX cp_store_slug_folded ON public.vendors(lower(store_slug)) WHERE store_slug IS NOT NULL AND store_slug<>'';
CREATE TABLE cp_market.store_publication(
 vendor_id uuid PRIMARY KEY REFERENCES public.vendors(id), biography varchar(500) NOT NULL,
 publish_support boolean NOT NULL, appearance jsonb NOT NULL, support jsonb NOT NULL
);
ALTER TABLE cp_market.store_publication ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cp_market.store_publication FROM PUBLIC,anon,authenticated,authenticator,service_role;
GRANT SELECT,INSERT,UPDATE ON cp_market.store_publication TO criticpick_vendor_executor;
CREATE POLICY store_owner ON cp_market.store_publication TO criticpick_vendor_executor USING(vendor_id=criticpick_private.session_uid()) WITH CHECK(vendor_id=criticpick_private.session_uid());
GRANT SELECT(store_slug,id),UPDATE(store_slug) ON public.vendors TO criticpick_vendor_executor;
CREATE POLICY store_slug_write ON public.vendors FOR UPDATE TO criticpick_vendor_executor USING(id=criticpick_private.session_uid() AND public.cp_catalog_vendor_access(id)) WITH CHECK(id=criticpick_private.session_uid());
CREATE POLICY store_slug_read ON public.vendors FOR SELECT TO criticpick_vendor_executor USING(id=criticpick_private.session_uid());
GRANT EXECUTE ON FUNCTION public.cp_vendor_store_settings_v2() TO criticpick_vendor_executor;
CREATE FUNCTION public.cp_store_editor_v3() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); result jsonb;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true THEN RAISE insufficient_privilege; END IF;
 SELECT public.cp_vendor_store_settings_v2() || jsonb_build_object('slug',v.store_slug,'biography',coalesce(s.biography,''),'publishSupport',coalesce(s.publish_support,false))
 INTO STRICT result FROM public.vendors v LEFT JOIN cp_market.store_publication s ON s.vendor_id=v.id WHERE v.id=actor;
 RETURN result;
END $$;
CREATE FUNCTION public.cp_store_save_v3(p_revision integer,p_display_name text,p_tagline text,p_description text,p_support_email text,p_support_phone text,p_preferences jsonb,p_slug text,p_biography text,p_publish boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=criticpick_private.session_uid(); saved jsonb; prefs jsonb;
BEGIN
 IF actor IS NULL OR public.cp_catalog_vendor_access(actor) IS DISTINCT FROM true THEN RAISE insufficient_privilege; END IF;
 IF p_slug IS NULL OR length(p_slug)>100 OR p_slug COLLATE "C" !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR p_biography ~ '[[:cntrl:]]' OR p_revision IS NULL THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('store:'||actor::text,0));
 IF (public.cp_vendor_store_settings_v2()->>'revision')::integer IS DISTINCT FROM p_revision THEN RAISE serialization_failure; END IF;
 PERFORM public.cp_vendor_save_store_settings_v2(p_revision=>p_revision,p_display_name=>p_display_name,p_tagline=>p_tagline,p_description=>p_description,p_support_email=>p_support_email,p_support_phone=>p_support_phone,p_preferences=>p_preferences);
 UPDATE public.vendors SET store_slug=p_slug WHERE id=actor AND store_slug IS DISTINCT FROM p_slug;
 saved:=public.cp_vendor_store_settings_v2(); prefs:=saved->'preferences';
 IF (saved->>'revision')::integer IS DISTINCT FROM p_revision+1 OR prefs IS DISTINCT FROM p_preferences THEN RAISE serialization_failure; END IF;
 INSERT INTO cp_market.store_publication VALUES(actor,p_biography,p_publish,
 jsonb_build_object('display_name',saved->>'display_name','description',saved->>'description','tagline',saved->>'tagline','primaryColor',prefs->>'primaryColor','accentColor',prefs->>'accentColor','storeTheme',prefs->>'storeTheme','cardStyle',prefs->>'cardStyle','defaultLanguage',prefs->>'defaultLanguage','timezone',prefs->>'timezone'),
 CASE WHEN p_publish THEN jsonb_build_object('email',saved->>'support_email','phone',saved->>'support_phone','whatsapp',prefs->>'whatsappNumber','hours',prefs->>'businessHours','address',prefs->>'physicalAddress') ELSE '{}' END)
 ON CONFLICT(vendor_id) DO UPDATE SET biography=excluded.biography,publish_support=excluded.publish_support,appearance=excluded.appearance,support=excluded.support;
 RETURN public.cp_store_editor_v3();
END $$;
GRANT SELECT ON cp_market.store_publication TO cp_listing_reader;
CREATE POLICY visible_profile ON cp_market.store_publication FOR SELECT TO cp_listing_reader USING(true);
CREATE FUNCTION public.cp_store_appearance_v1(p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT s.appearance||jsonb_build_object('biography',s.biography,'support',CASE WHEN s.publish_support THEN s.support ELSE '{}' END)
 FROM public.vendors v JOIN cp_market.store_publication s ON s.vendor_id=v.id WHERE v.store_slug=p_slug AND v.is_approved AND v.account_status='active' AND v.id=v.user_id
$$;
GRANT CREATE ON SCHEMA public TO criticpick_vendor_executor,cp_listing_reader;
ALTER FUNCTION public.cp_store_editor_v3() OWNER TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_store_save_v3(integer,text,text,text,text,text,jsonb,text,text,boolean) OWNER TO criticpick_vendor_executor;
ALTER FUNCTION public.cp_store_appearance_v1(text) OWNER TO cp_listing_reader;
REVOKE CREATE ON SCHEMA public FROM criticpick_vendor_executor,cp_listing_reader;
REVOKE ALL ON FUNCTION public.cp_store_editor_v3(),public.cp_store_save_v3(integer,text,text,text,text,text,jsonb,text,text,boolean),public.cp_store_appearance_v1(text) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION public.cp_store_editor_v3(),public.cp_store_save_v3(integer,text,text,text,text,text,jsonb,text,text,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cp_store_appearance_v1(text) TO anon,authenticated;
COMMIT;
