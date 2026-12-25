BEGIN;

CREATE FUNCTION public.cp_affiliate_direct_list_v1(
    p_after uuid DEFAULT NULL
)
RETURNS TABLE (
    id uuid,
    full_name text,
    rank text,
    created_at timestamptz,
    parent_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
    v_user_id uuid;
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

    RETURN QUERY
    SELECT
        a.id,
        a.full_name,
        a.rank,
        a.created_at,
        a.parent_id
    FROM public.affiliates a
    WHERE a.parent_id = v_user_id
      AND a.id <> v_user_id
      AND a.status = 'approved'
      AND (p_after IS NULL OR a.id > p_after)
    ORDER BY a.id
    LIMIT 100;
END;
$function$;

REVOKE ALL ON FUNCTION
    public.cp_affiliate_direct_list_v1(uuid)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.cp_affiliate_direct_list_v1(uuid)
TO authenticated;

COMMIT;
