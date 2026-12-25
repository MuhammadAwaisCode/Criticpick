BEGIN;

CREATE FUNCTION public.cp_affiliate_direct_count_v1()
RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
    v_user_id uuid;
    v_count bigint;
BEGIN
    v_user_id := auth.uid();

    IF v_user_id IS NULL
       OR auth.role() IS DISTINCT FROM 'authenticated'
       OR public.cp_affiliate_session_verified_v1()
          IS DISTINCT FROM TRUE
       OR public.cp_affiliate_approved_session_v1()
          IS DISTINCT FROM TRUE
    THEN
        RAISE EXCEPTION 'Affiliate access denied'
            USING ERRCODE = '42501';
    END IF;

    SELECT COUNT(*)
    INTO v_count
    FROM public.affiliates a
    WHERE a.parent_id = v_user_id
      AND a.id <> v_user_id
      AND a.status = 'approved';

    RETURN v_count;
END;
$function$;

REVOKE ALL
ON FUNCTION public.cp_affiliate_direct_count_v1()
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE
ON FUNCTION public.cp_affiliate_direct_count_v1()
TO authenticated;

COMMIT;
