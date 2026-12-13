BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $guard$
DECLARE
    v_id uuid := 'efc79c0e-9151-430d-987c-dc090c4e9b66';
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Expected postgres role';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM auth.users u
        JOIN public.profiles p ON p.id = u.id
        WHERE u.id = v_id
          AND u.role = 'cp_product_media_writer'
          AND u.email_confirmed_at IS NOT NULL
          AND p.status = 'inactive'
    ) THEN
        RAISE EXCEPTION 'Writer identity invalid';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = v_id
    ) OR EXISTS (
        SELECT 1 FROM public.vendors
        WHERE id = v_id OR user_id = v_id
    ) THEN
        RAISE EXCEPTION 'Marketplace isolation failed';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'cp_product_media_writer'
          AND NOT rolcanlogin
          AND NOT rolsuper
          AND NOT rolbypassrls
          AND NOT rolinherit
          AND NOT rolcreaterole
          AND NOT rolcreatedb
          AND NOT rolreplication
    ) THEN
        RAISE EXCEPTION 'Unsafe writer role';
    END IF;

    IF pg_has_role(
        'authenticator',
        'cp_product_media_writer',
        'MEMBER'
    ) THEN
        RAISE EXCEPTION 'Writer already activated';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'authenticator'
          AND NOT rolinherit
    ) THEN
        RAISE EXCEPTION 'Authenticator baseline invalid';
    END IF;

    UPDATE cp_product_media.writer_binding
    SET writer_id = v_id
    WHERE singleton IS TRUE
      AND writer_id IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Writer binding unavailable';
    END IF;
END;
$guard$;

GRANT cp_product_media_writer TO authenticator;

COMMIT;

SELECT
    writer_id IS NOT NULL AS writer_bound,
    pg_has_role(
        'authenticator',
        'cp_product_media_writer',
        'MEMBER'
    ) AS writer_activated
FROM cp_product_media.writer_binding;
