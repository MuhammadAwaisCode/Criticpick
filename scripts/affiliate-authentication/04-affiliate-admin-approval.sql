-- Local migration draft.
-- Requires staging validation before production approval.

BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;

-- UUID revision matches the existing admin UI contract.

ALTER TABLE public.affiliates
ADD COLUMN cp_review_revision uuid
NOT NULL DEFAULT gen_random_uuid();

-- Private immutable decision history.

CREATE TABLE criticpick_affiliate_auth.admin_decisions (
    id uuid PRIMARY KEY,
    request_id uuid NOT NULL UNIQUE,
    affiliate_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    previous_revision uuid NOT NULL,
    previous_status text NOT NULL,
    status text NOT NULL,
    action text NOT NULL,
    reason text NOT NULL,
    role_present boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),

    CHECK (actor_id <> affiliate_id),

    CHECK (
        char_length(reason) BETWEEN 3 AND 500
        AND reason !~ '[[:cntrl:]]'
    ),

    CHECK (
        (previous_status = 'pending'
         AND action = 'approve'
         AND status = 'approved')

        OR

        (previous_status = 'pending'
         AND action = 'reject'
         AND status = 'rejected')

        OR

        (previous_status = 'approved'
         AND action = 'suspend'
         AND status = 'suspended')

        OR

        (previous_status = 'suspended'
         AND action = 'reactivate'
         AND status = 'approved')
    ),

    CHECK (role_present = (status = 'approved'))
);

CREATE INDEX cp_admin_decisions_affiliate_idx
ON criticpick_affiliate_auth.admin_decisions (
    affiliate_id,
    created_at DESC
);

ALTER TABLE criticpick_affiliate_auth.admin_decisions
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
criticpick_affiliate_auth.admin_decisions
FROM PUBLIC, anon, authenticated, service_role;

-- Activation requires real application evidence,
-- confirmed identity and eligible account membership.

CREATE FUNCTION criticpick_affiliate_auth.activation_ready(
    p_affiliate_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.affiliates a

        JOIN public.profiles p
            ON p.id = a.id

        JOIN auth.users u
            ON u.id = a.id

        JOIN criticpick_affiliate_auth.application_evidence e
            ON e.affiliate_id = a.id

        WHERE a.id = p_affiliate_id
          AND a.status IN ('pending', 'suspended')
          AND p.status = 'active'
          AND u.email_confirmed_at IS NOT NULL
          AND u.deleted_at IS NULL
          AND u.is_anonymous = false

          AND (
              u.banned_until IS NULL
              OR u.banned_until <= now()
          )

          AND (
              e.sponsor_code IS NULL
              OR a.parent_id IS NOT NULL
          )

          AND EXISTS (
              SELECT 1
              FROM public.user_roles ur
              JOIN public.roles r
                  ON r.id = ur.role_id
              WHERE ur.user_id = a.id
                AND r.name IN ('customer', 'vendor')
          )

          AND NOT EXISTS (
              SELECT 1
              FROM public.user_roles ur
              JOIN public.roles r
                  ON r.id = ur.role_id
              WHERE ur.user_id = a.id
                AND r.name IN ('affiliate', 'superadmin')
          )
    );
$$;

REVOKE ALL ON FUNCTION
criticpick_affiliate_auth.activation_ready(uuid)
FROM PUBLIC, anon, authenticated, service_role;

-- Read-only admin review snapshots.

CREATE FUNCTION public.cp_affiliate_admin_snapshots_v1(
    p_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF public.is_superadmin()
       IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Admin access denied'
            USING ERRCODE = '42501';
    END IF;

    IF p_ids IS NULL
       OR cardinality(p_ids) > 50
       OR array_position(p_ids, NULL::uuid) IS NOT NULL
       OR cardinality(p_ids) <> (
           SELECT count(DISTINCT x.id)
           FROM unnest(p_ids) AS x(id)
       )
    THEN
        RAISE EXCEPTION 'Invalid review request'
            USING ERRCODE = '22023';
    END IF;

    RETURN COALESCE((
        SELECT jsonb_agg(
            jsonb_build_object(
                'id', a.id,
                'status', a.status,
                'revision', a.cp_review_revision,

                'activation_ready',
                    criticpick_affiliate_auth.activation_ready(
                        a.id
                    ),

                'last_decision',
                    CASE
                        WHEN d.id IS NULL THEN NULL
                        ELSE jsonb_build_object(
                            'id', d.id,
                            'actor_id', d.actor_id,
                            'reason', d.reason,
                            'action', d.action,
                            'at', d.created_at
                        )
                    END
            )
            ORDER BY a.id
        )
        FROM public.affiliates a

        LEFT JOIN
        criticpick_affiliate_auth.admin_decisions d
            ON d.id = a.cp_review_revision
           AND d.affiliate_id = a.id

        WHERE a.id = ANY(p_ids)
    ), '[]'::jsonb);
END;
$$;

-- Transactional approval, rejection,
-- suspension and reactivation.

CREATE FUNCTION public.cp_decide_affiliate_v1(
    p_affiliate_id uuid,
    p_expected_status text,
    p_expected_revision uuid,
    p_request_id uuid,
    p_action text,
    p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid := auth.uid();

    target public.affiliates%ROWTYPE;

    previous
        criticpick_affiliate_auth.admin_decisions%ROWTYPE;

    affiliate_role public.roles.id%TYPE;

    next_status text;
    audit_id uuid;
    assigned boolean;
BEGIN
    IF actor IS NULL
       OR public.is_superadmin()
          IS DISTINCT FROM true
       OR actor = p_affiliate_id
    THEN
        RAISE EXCEPTION 'Admin access denied'
            USING ERRCODE = '42501';
    END IF;

    IF p_affiliate_id IS NULL
       OR p_expected_revision IS NULL
       OR p_request_id IS NULL
       OR p_reason IS NULL
       OR char_length(p_reason) > 500
       OR char_length(btrim(p_reason)) < 3
       OR p_reason ~ '[[:cntrl:]]'
    THEN
        RAISE EXCEPTION 'Invalid decision'
            USING ERRCODE = '22023';
    END IF;

    p_reason := btrim(p_reason);

    -- Same lock order as application submission.

    PERFORM 1
    FROM public.profiles p
    WHERE p.id = p_affiliate_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Applicant unavailable';
    END IF;

    SELECT *
    INTO target
    FROM public.affiliates a
    WHERE a.id = p_affiliate_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Application unavailable';
    END IF;

    -- Idempotent retry of a confirmed decision.
    -- A stale or conflicting retry is rejected.

    SELECT *
    INTO previous
    FROM criticpick_affiliate_auth.admin_decisions d
    WHERE d.request_id = p_request_id;

    IF FOUND THEN
        IF previous.actor_id = actor
           AND previous.affiliate_id = p_affiliate_id
           AND previous.previous_revision = p_expected_revision
           AND previous.previous_status = p_expected_status
           AND previous.action = p_action
           AND previous.reason = p_reason
           AND target.cp_review_revision = previous.id
           AND target.status = previous.status
        THEN
            RETURN jsonb_build_object(
                'affiliate_id', previous.affiliate_id,
                'actor_id', previous.actor_id,
                'request_id', previous.request_id,
                'previous_status', previous.previous_status,
                'status', previous.status,
                'action', previous.action,
                'role_present', previous.role_present,
                'audit_id', previous.id
            );
        END IF;

        RAISE EXCEPTION 'Conflicting decision request';
    END IF;

    IF target.status IS DISTINCT FROM p_expected_status
       OR target.cp_review_revision
          IS DISTINCT FROM p_expected_revision
    THEN
        RAISE EXCEPTION 'Application changed. Refresh review';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        WHERE ur.user_id = target.id
          AND r.name = 'superadmin'
    ) THEN
        RAISE EXCEPTION 'Privileged account excluded'
            USING ERRCODE = '42501';
    END IF;

    next_status := CASE
        WHEN target.status = 'pending'
             AND p_action = 'approve'
            THEN 'approved'

        WHEN target.status = 'pending'
             AND p_action = 'reject'
            THEN 'rejected'

        WHEN target.status = 'approved'
             AND p_action = 'suspend'
            THEN 'suspended'

        WHEN target.status = 'suspended'
             AND p_action = 'reactivate'
            THEN 'approved'

        ELSE NULL
    END;

    IF next_status IS NULL THEN
        RAISE EXCEPTION 'Invalid status transition'
            USING ERRCODE = '22023';
    END IF;

    SELECT r.id
    INTO affiliate_role
    FROM public.roles r
    WHERE r.name = 'affiliate';

    IF affiliate_role IS NULL THEN
        RAISE EXCEPTION 'Affiliate role unavailable';
    END IF;

    IF next_status = 'approved' THEN

        IF criticpick_affiliate_auth.activation_ready(
            target.id
        ) IS DISTINCT FROM true
        THEN
            RAISE EXCEPTION 'Activation evidence unavailable';
        END IF;

        INSERT INTO public.user_roles (
            user_id,
            role_id
        )
        VALUES (
            target.id,
            affiliate_role
        )
        ON CONFLICT (user_id, role_id)
        DO NOTHING;

    ELSE

        DELETE FROM public.user_roles
        WHERE user_id = target.id
          AND role_id = affiliate_role;

    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = target.id
          AND ur.role_id = affiliate_role
    )
    INTO assigned;

    IF assigned IS DISTINCT FROM
        (next_status = 'approved')
    THEN
        RAISE EXCEPTION 'Role assignment not confirmed';
    END IF;

    audit_id := gen_random_uuid();

    UPDATE public.affiliates a
    SET status = next_status,

        referral_code = CASE
            WHEN next_status = 'approved'
                 AND a.referral_code IS NULL
            THEN gen_random_uuid()::text
            ELSE a.referral_code
        END,

        cp_review_revision = audit_id

    WHERE a.id = target.id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Application update unconfirmed';
    END IF;

    INSERT INTO
    criticpick_affiliate_auth.admin_decisions (
        id,
        request_id,
        affiliate_id,
        actor_id,
        previous_revision,
        previous_status,
        status,
        action,
        reason,
        role_present
    )
    VALUES (
        audit_id,
        p_request_id,
        target.id,
        actor,
        p_expected_revision,
        p_expected_status,
        next_status,
        p_action,
        p_reason,
        assigned
    );

    RETURN jsonb_build_object(
        'affiliate_id', target.id,
        'actor_id', actor,
        'request_id', p_request_id,
        'previous_status', p_expected_status,
        'status', next_status,
        'action', p_action,
        'role_present', assigned,
        'audit_id', audit_id
    );
END;
$$;

REVOKE ALL ON FUNCTION
public.cp_affiliate_admin_snapshots_v1(uuid[])
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
public.cp_affiliate_admin_snapshots_v1(uuid[])
TO authenticated;

REVOKE ALL ON FUNCTION
public.cp_decide_affiliate_v1(
    uuid, text, uuid, uuid, text, text
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
public.cp_decide_affiliate_v1(
    uuid, text, uuid, uuid, text, text
)
TO authenticated;

COMMIT;
