-- Emergency rollback for migration 06 only.
-- Do not execute after writer activation without review.
BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $guard$
DECLARE
    v_role oid;
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Expected postgres migration role';
    END IF;

    SELECT oid INTO STRICT v_role
    FROM pg_roles
    WHERE rolname = 'cp_product_media_writer'
      AND NOT rolcanlogin
      AND NOT rolsuper
      AND NOT rolbypassrls
      AND NOT rolinherit
      AND NOT rolcreaterole
      AND NOT rolcreatedb
      AND NOT rolreplication;

    IF EXISTS (
        SELECT 1 FROM auth.users
        WHERE role = 'cp_product_media_writer'
    ) THEN
        RAISE EXCEPTION 'Writer account exists; stop rollback';
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_auth_members m
        WHERE m.member = v_role
           OR (
               m.roleid = v_role
               AND m.member <> (
                   SELECT oid FROM pg_roles
                   WHERE rolname = 'postgres'
               )
           )
    ) THEN
        RAISE EXCEPTION 'Writer membership changed';
    END IF;
END;
$guard$;

DROP ROLE cp_product_media_writer;

COMMIT;
