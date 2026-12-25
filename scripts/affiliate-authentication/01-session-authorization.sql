BEGIN;

CREATE SCHEMA criticpick_affiliate_auth;

REVOKE ALL ON SCHEMA criticpick_affiliate_auth
FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE criticpick_affiliate_auth.verified_sessions (
    session_id uuid PRIMARY KEY
        REFERENCES auth.sessions(id) ON DELETE CASCADE,

    user_id uuid NOT NULL
        REFERENCES auth.users(id) ON DELETE CASCADE,

    email text NOT NULL,

    verified_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE criticpick_affiliate_auth.verified_sessions
    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
criticpick_affiliate_auth.verified_sessions
FROM PUBLIC, anon, authenticated, service_role;

-- Confirm ownership and validity of the Auth session.

CREATE FUNCTION criticpick_affiliate_auth.valid_session(
    p_user uuid,
    p_session uuid,
    p_email text
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM auth.sessions s
        JOIN auth.users u
            ON u.id = s.user_id
        JOIN public.profiles p
            ON p.id = u.id
        WHERE s.id = p_session
          AND s.user_id = p_user
          AND u.email = p_email
          AND u.email_confirmed_at IS NOT NULL
          AND u.deleted_at IS NULL
          AND u.is_anonymous = false
          AND p.status = 'active'
          AND (
              u.banned_until IS NULL
              OR u.banned_until <= now()
          )
          AND (
              s.not_after IS NULL
              OR s.not_after > now()
          )
    );
$$;

REVOKE ALL ON FUNCTION
criticpick_affiliate_auth.valid_session(uuid, uuid, text)
FROM PUBLIC, anon, authenticated, service_role;

-- Trusted server records proof only after both
-- native password and native email OTP verification.

CREATE FUNCTION public.cp_record_affiliate_session_v1(
    p_user uuid,
    p_session uuid,
    p_email text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role'
       OR p_user IS NULL
       OR p_session IS NULL
       OR p_email IS NULL
       OR char_length(p_email) > 254
    THEN
        RETURN false;
    END IF;

    IF NOT criticpick_affiliate_auth.valid_session(
        p_user,
        p_session,
        p_email
    ) THEN
        RETURN false;
    END IF;

    INSERT INTO criticpick_affiliate_auth.verified_sessions (
        session_id,
        user_id,
        email
    )
    VALUES (
        p_session,
        p_user,
        p_email
    )
    ON CONFLICT (session_id) DO NOTHING;

    RETURN EXISTS (
        SELECT 1
        FROM criticpick_affiliate_auth.verified_sessions v
        WHERE v.session_id = p_session
          AND v.user_id = p_user
          AND v.email = p_email
    );
END;
$$;

-- Authenticated users may check only their own session.

CREATE FUNCTION public.cp_affiliate_session_verified_v1()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT
        COALESCE(
            auth.jwt()->>'role' = 'authenticated',
            false
        )
        AND EXISTS (
            SELECT 1
            FROM criticpick_affiliate_auth.verified_sessions v
            WHERE v.user_id = auth.uid()
              AND v.session_id::text =
                  auth.jwt()->>'session_id'
              AND criticpick_affiliate_auth.valid_session(
                  v.user_id,
                  v.session_id,
                  v.email
              )
        );
$$;

REVOKE ALL ON FUNCTION
public.cp_record_affiliate_session_v1(uuid, uuid, text)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
public.cp_affiliate_session_verified_v1()
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
public.cp_record_affiliate_session_v1(uuid, uuid, text)
TO service_role;

GRANT EXECUTE ON FUNCTION
public.cp_affiliate_session_verified_v1()
TO authenticated;

COMMIT;
