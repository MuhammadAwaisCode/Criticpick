
BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

CREATE TABLE cp_vendor_account.policy_reviews (
    vendor_id uuid NOT NULL
        REFERENCES public.vendors(id) ON DELETE CASCADE,
    revision integer NOT NULL CHECK (revision > 0),
    decision text NOT NULL
        CHECK (decision IN ('approved', 'rejected')),
    reason text NOT NULL DEFAULT ''
        CHECK (char_length(reason) <= 500),
    reviewed_by uuid NOT NULL,
    reviewed_at timestamptz NOT NULL DEFAULT now(),
    revoked_by uuid,
    revoked_at timestamptz,
    revocation_reason text,
    PRIMARY KEY (vendor_id, revision),
    CHECK (reviewed_by <> vendor_id),
    CHECK (
        (revoked_at IS NULL AND revoked_by IS NULL
         AND revocation_reason IS NULL)
        OR
        (decision = 'approved' AND revoked_at IS NOT NULL
         AND revoked_by IS NOT NULL
         AND revoked_by <> vendor_id
         AND revocation_reason IS NOT NULL
         AND char_length(revocation_reason) BETWEEN 1 AND 500)
    )
);

ALTER TABLE cp_vendor_account.policy_reviews
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON cp_vendor_account.policy_reviews
FROM PUBLIC, anon, authenticated,
     authenticator, service_role;

CREATE VIEW cp_vendor_account.policy_candidates AS
SELECT
    v.id AS vendor_id,
    v.store_slug,
    s.revision,
    jsonb_build_object(
        'acceptReturns', true,
        'returnWindowDays', 7,
        'returnPolicyDetails', s.fields ->> 'returnPolicyDetails',
        'warrantyDetails', s.fields ->> 'warrantyDetails',
        'termsAndConditions', s.fields ->> 'termsAndConditions'
    ) AS fields
FROM cp_vendor_account.settings s
JOIN public.vendors v ON v.id = s.vendor_id
JOIN public.profiles p ON p.id = v.user_id
JOIN auth.users u ON u.id = v.user_id
WHERE s.section = 'policies'
AND s.revision > 0
AND s.fields @> '{"acceptReturns":true,"returnWindowDays":7}'
AND jsonb_typeof(s.fields -> 'returnPolicyDetails') = 'string'
AND jsonb_typeof(s.fields -> 'warrantyDetails') = 'string'
AND jsonb_typeof(s.fields -> 'termsAndConditions') = 'string'
AND char_length(s.fields ->> 'returnPolicyDetails') <= 4000
AND char_length(s.fields ->> 'warrantyDetails') <= 4000
AND char_length(s.fields ->> 'termsAndConditions') <= 4000
AND v.id = v.user_id
AND v.is_approved IS TRUE
AND v.account_status = 'active'
AND p.status = 'active'
AND u.email_confirmed_at IS NOT NULL
AND EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = v.id
    AND r.name = 'vendor'
);

REVOKE ALL ON cp_vendor_account.policy_candidates
FROM PUBLIC, anon, authenticated,
     authenticator, service_role;

-- Super Admin review queue

CREATE FUNCTION public.cp_store_policy_queue_v1(
    p_state text,
    p_after uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF public.is_superadmin() IS DISTINCT FROM true
       OR auth.uid() IS NULL
    THEN
        RAISE insufficient_privilege;
    END IF;

    IF p_state IS NULL OR p_state NOT IN
        ('pending', 'approved', 'rejected', 'revoked')
    THEN
        RAISE invalid_parameter_value;
    END IF;

    RETURN COALESCE((
        SELECT jsonb_agg(to_jsonb(q) ORDER BY q.vendor_id)
        FROM (
            SELECT
                c.vendor_id,
                c.store_slug,
                c.revision,
                c.fields,
                CASE
                    WHEN r.revoked_at IS NOT NULL THEN 'revoked'
                    ELSE COALESCE(r.decision, 'pending')
                END AS state,
                COALESCE(r.revocation_reason, r.reason, '') AS reason,
                r.reviewed_at
            FROM cp_vendor_account.policy_candidates c
            LEFT JOIN cp_vendor_account.policy_reviews r
                ON r.vendor_id = c.vendor_id
                AND r.revision = c.revision
            WHERE c.vendor_id <> auth.uid()
            AND (p_after IS NULL OR c.vendor_id > p_after)
            AND (
                CASE
                    WHEN r.revoked_at IS NOT NULL THEN 'revoked'
                    ELSE COALESCE(r.decision, 'pending')
                END
            ) = p_state
            ORDER BY c.vendor_id
            LIMIT 26
        ) q
    ), '[]'::jsonb);
END;
$$;

-- Revision-bound approval, rejection and revocation

CREATE FUNCTION public.cp_store_policy_decide_v1(
    p_vendor uuid,
    p_revision integer,
    p_decision text,
    p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid := auth.uid();
    saved cp_vendor_account.policy_reviews;
BEGIN
    IF public.is_superadmin() IS DISTINCT FROM true
       OR actor IS NULL
       OR actor = p_vendor
    THEN
        RAISE insufficient_privilege;
    END IF;

    IF p_vendor IS NULL
       OR p_revision IS NULL
       OR p_revision < 1
       OR p_decision IS NULL
       OR p_decision NOT IN ('approved','rejected','revoked')
       OR p_reason IS NULL
       OR char_length(p_reason) > 500
       OR p_reason ~ '[<>[:cntrl:]]'
       OR (
           p_decision IN ('rejected','revoked')
           AND btrim(p_reason) = ''
       )
    THEN
        RAISE invalid_parameter_value;
    END IF;

    PERFORM 1
    FROM cp_vendor_account.settings
    WHERE vendor_id = p_vendor
    AND section = 'policies'
    AND revision = p_revision
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE serialization_failure;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM cp_vendor_account.policy_candidates
        WHERE vendor_id = p_vendor
        AND revision = p_revision
    ) THEN
        RAISE insufficient_privilege;
    END IF;

    IF p_decision = 'revoked' THEN

        UPDATE cp_vendor_account.policy_reviews
        SET revoked_by = actor,
            revoked_at = now(),
            revocation_reason = btrim(p_reason)
        WHERE vendor_id = p_vendor
        AND revision = p_revision
        AND decision = 'approved'
        AND revoked_at IS NULL
        RETURNING * INTO saved;

        IF NOT FOUND THEN
            RAISE serialization_failure;
        END IF;

    ELSE

        INSERT INTO cp_vendor_account.policy_reviews (
            vendor_id, revision, decision,
            reason, reviewed_by
        )
        VALUES (
            p_vendor, p_revision, p_decision,
            btrim(p_reason), actor
        )
        ON CONFLICT (vendor_id, revision)
        DO NOTHING
        RETURNING * INTO saved;

        IF NOT FOUND THEN
            RAISE serialization_failure;
        END IF;

    END IF;

    RETURN jsonb_build_object(
        'vendor_id', saved.vendor_id,
        'revision', saved.revision,
        'state', CASE
            WHEN saved.revoked_at IS NOT NULL THEN 'revoked'
            ELSE saved.decision
        END
    );
END;
$$;

-- Vendor can read only their own review status

CREATE FUNCTION public.cp_store_policy_status_v1()
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT jsonb_build_object(
        'revision', s.revision,
        'state', CASE
            WHEN s.revision = 0 THEN 'draft'
            WHEN r.revoked_at IS NOT NULL THEN 'revoked'
            ELSE COALESCE(r.decision, 'pending')
        END,
        'reason', COALESCE(
            r.revocation_reason, r.reason, ''
        )
    )
    FROM cp_vendor_account.settings s
    LEFT JOIN cp_vendor_account.policy_reviews r
        ON r.vendor_id = s.vendor_id
        AND r.revision = s.revision
    WHERE s.vendor_id = cp_vendor_account.owner_id()
    AND s.section = 'policies';
$$;

-- Public reader: approved current revision only

CREATE FUNCTION public.cp_public_store_policies_v1(
    p_slug text
)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT c.fields
    FROM cp_vendor_account.policy_candidates c
    JOIN cp_vendor_account.policy_reviews r
        ON r.vendor_id = c.vendor_id
        AND r.revision = c.revision
    WHERE c.store_slug = p_slug
    AND char_length(p_slug) BETWEEN 1 AND 100
    AND p_slug COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    AND r.decision = 'approved'
    AND r.revoked_at IS NULL;
$$;

REVOKE ALL ON FUNCTION
    public.cp_store_policy_queue_v1(text,uuid),
    public.cp_store_policy_decide_v1(uuid,integer,text,text),
    public.cp_store_policy_status_v1(),
    public.cp_public_store_policies_v1(text)
FROM PUBLIC, anon, authenticated,
     authenticator, service_role;

GRANT EXECUTE ON FUNCTION
    public.cp_store_policy_queue_v1(text,uuid),
    public.cp_store_policy_decide_v1(uuid,integer,text,text),
    public.cp_store_policy_status_v1()
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.cp_public_store_policies_v1(text)
TO anon, authenticated;

COMMIT;
