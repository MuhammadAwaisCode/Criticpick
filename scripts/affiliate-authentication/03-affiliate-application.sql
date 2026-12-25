-- Local migration draft.
-- Requires reviewed session authorization migrations.

BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;

-- Private evidence of application submission and consent.

CREATE TABLE criticpick_affiliate_auth.application_evidence (
    affiliate_id uuid PRIMARY KEY
        REFERENCES public.affiliates(id) ON DELETE CASCADE,

    sponsor_code text,

    terms_accepted_at timestamptz NOT NULL
        DEFAULT now(),

    submitted_at timestamptz NOT NULL
        DEFAULT now(),

    revision bigint NOT NULL DEFAULT 1
        CHECK (revision > 0),

    CHECK (
        sponsor_code IS NULL
        OR sponsor_code ~ '^[A-Za-z0-9_-]{1,128}$'
    )
);

ALTER TABLE
criticpick_affiliate_auth.application_evidence
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
criticpick_affiliate_auth.application_evidence
FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.cp_submit_affiliate_application_v1(
    p_sponsor_code text,
    p_terms_accepted boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
    actor uuid := auth.uid();

    applicant public.profiles%ROWTYPE;
    existing public.affiliates%ROWTYPE;
    sponsor uuid;
    intent text;
BEGIN
    -- Require the current OTP-verified session.

    IF actor IS NULL
       OR auth.jwt()->>'role'
          IS DISTINCT FROM 'authenticated'
       OR public.cp_affiliate_session_verified_v1()
          IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Affiliate access denied'
            USING ERRCODE = '42501';
    END IF;

    IF p_terms_accepted IS DISTINCT FROM true
       OR (
           p_sponsor_code IS NOT NULL
           AND (
               char_length(p_sponsor_code) > 128
               OR p_sponsor_code !~
                   '^[A-Za-z0-9_-]{1,128}$'
           )
       )
    THEN
        RAISE EXCEPTION 'Invalid application'
            USING ERRCODE = '22023';
    END IF;

    -- Serialize submissions for the same account.

    SELECT *
    INTO applicant
    FROM public.profiles
    WHERE id = actor
    FOR UPDATE;

    IF NOT FOUND
       OR applicant.status IS DISTINCT FROM 'active'
    THEN
        RAISE EXCEPTION 'Applicant unavailable'
            USING ERRCODE = '42501';
    END IF;

    -- Registration intent is not a role grant.

    SELECT u.raw_user_meta_data->>'registration_intent'
    INTO intent
    FROM auth.users u
    WHERE u.id = actor
      AND u.email_confirmed_at IS NOT NULL
      AND u.deleted_at IS NULL
      AND u.is_anonymous = false;

    IF intent IS DISTINCT FROM 'affiliate'
    THEN
        RAISE EXCEPTION 'Applicant unavailable'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        WHERE ur.user_id = actor
          AND r.name IN ('customer', 'vendor')
    )
    OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        WHERE ur.user_id = actor
          AND r.name IN ('affiliate', 'superadmin')
    )
    THEN
        RAISE EXCEPTION 'Applicant unavailable'
            USING ERRCODE = '42501';
    END IF;

    -- An identical retry must not create a duplicate
    -- or modify the original application.

    SELECT *
    INTO existing
    FROM public.affiliates
    WHERE id = actor
    FOR UPDATE;

    IF FOUND THEN
        IF existing.status = 'pending'
           AND EXISTS (
               SELECT 1
               FROM criticpick_affiliate_auth.application_evidence e
               WHERE e.affiliate_id = actor
                 AND e.sponsor_code IS NOT DISTINCT FROM
                     p_sponsor_code
           )
        THEN
            RETURN jsonb_build_object(
                'id', actor,
                'status', 'pending',
                'sponsor_bound',
                    existing.parent_id IS NOT NULL
            );
        END IF;

        RAISE EXCEPTION 'Application already exists'
            USING ERRCODE = '22023';
    END IF;

    -- Optional sponsor must be a valid approved affiliate.

    IF p_sponsor_code IS NOT NULL THEN
        SELECT a.id
        INTO sponsor
        FROM public.affiliates a
        WHERE a.referral_code = p_sponsor_code
          AND a.id <> actor
          AND public.cp_affiliate_link_owner_active(a.id)
        FOR SHARE;

        IF sponsor IS NULL THEN
            RAISE EXCEPTION 'Sponsor unavailable'
                USING ERRCODE = '22023';
        END IF;
    END IF;

    -- No role assignment, commission or referral reward.

    INSERT INTO public.affiliates (
        id,
        parent_id,
        full_name,
        phone,
        country,
        address,
        rank,
        status,
        earnings,
        sales_volume
    )
    VALUES (
        actor,
        sponsor,
        applicant.full_name,
        applicant.phone,
        applicant.country,
        applicant.address,
        'Starter',
        'pending',
        0,
        0
    );

    INSERT INTO
    criticpick_affiliate_auth.application_evidence (
        affiliate_id,
        sponsor_code
    )
    VALUES (
        actor,
        p_sponsor_code
    );

    RETURN jsonb_build_object(
        'id', actor,
        'status', 'pending',
        'sponsor_bound', sponsor IS NOT NULL
    );
END;
$function$;

REVOKE ALL ON FUNCTION
public.cp_submit_affiliate_application_v1(text, boolean)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
public.cp_submit_affiliate_application_v1(text, boolean)
TO authenticated;

COMMIT;
