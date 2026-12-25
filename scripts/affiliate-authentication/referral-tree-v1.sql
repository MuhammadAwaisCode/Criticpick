BEGIN;

CREATE FUNCTION public.cp_affiliate_referral_tree_v1(
    p_after uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
    v_user_id uuid;
    v_result jsonb;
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

    WITH tier1 AS (
        SELECT
            a.id,
            a.parent_id,
            a.full_name,
            a.rank,
            a.created_at,
            1 AS tier
        FROM public.affiliates a
        WHERE a.parent_id = v_user_id
          AND a.id <> v_user_id
          AND a.status = 'approved'
    ),
    tier2 AS (
        SELECT
            a.id,
            a.parent_id,
            a.full_name,
            a.rank,
            a.created_at,
            2 AS tier
        FROM public.affiliates a
        JOIN tier1 t
            ON a.parent_id = t.id
        WHERE a.status = 'approved'
          AND a.id <> v_user_id
          AND NOT EXISTS (
              SELECT 1
              FROM tier1 d
              WHERE d.id = a.id
          )
    ),
    network AS (
        SELECT * FROM tier1

        UNION ALL

        SELECT * FROM tier2
    ),
    page_rows AS (
        SELECT *
        FROM network
        WHERE p_after IS NULL
           OR id > p_after
        ORDER BY id
        LIMIT 100
    )
    SELECT jsonb_build_object(
        'owner_id', v_user_id,
        'tier1_count', (SELECT COUNT(*) FROM tier1),
        'tier2_count', (SELECT COUNT(*) FROM tier2),
        'total_count', (SELECT COUNT(*) FROM network),
        'rows', COALESCE(
            (
                SELECT jsonb_agg(
                    to_jsonb(r) ORDER BY r.id
                )
                FROM page_rows r
            ),
            '[]'::jsonb
        )
    )
    INTO v_result;

    RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION
    public.cp_affiliate_referral_tree_v1(uuid)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.cp_affiliate_referral_tree_v1(uuid)
TO authenticated;

COMMIT;
