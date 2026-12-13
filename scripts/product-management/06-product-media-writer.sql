-- PM-10B.3: Provision an inactive, restricted media writer role.
BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Expected postgres migration role';
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'cp_product_media_writer'
    ) THEN
        RAISE EXCEPTION 'Media writer already exists';
    END IF;

    IF EXISTS (
        SELECT 1 FROM auth.users
        WHERE role = 'cp_product_media_writer'
    ) THEN
        RAISE EXCEPTION 'Unexpected media writer account';
    END IF;
END;
$guard$;

CREATE ROLE cp_product_media_writer
    NOLOGIN
    NOINHERIT
    NOCREATEDB
    NOCREATEROLE;

DO $verify$
DECLARE
    v_role oid;
BEGIN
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
        SELECT 1
        FROM pg_auth_members m
        WHERE m.member = v_role
           OR (
               m.roleid = v_role
               AND m.member <> (
                   SELECT oid FROM pg_roles
                   WHERE rolname = 'postgres'
               )
           )
    ) THEN
        RAISE EXCEPTION 'Unexpected role membership';
    END IF;

    IF has_any_column_privilege(
        v_role, 'storage.objects', 'SELECT'
    ) OR has_any_column_privilege(
        v_role, 'storage.objects', 'INSERT'
    ) OR has_any_column_privilege(
        v_role, 'storage.objects', 'UPDATE'
    ) OR has_table_privilege(
        v_role, 'storage.objects', 'DELETE,TRUNCATE'
    ) THEN
        RAISE EXCEPTION 'Unexpected Storage privileges';
    END IF;

    IF has_any_column_privilege(
        v_role,
        'public.product_image_validation_receipts',
        'SELECT,INSERT,UPDATE'
    ) OR has_table_privilege(
        v_role,
        'public.product_image_validation_receipts',
        'DELETE,TRUNCATE'
    ) THEN
        RAISE EXCEPTION 'Unexpected receipt privileges';
    END IF;
END;
$verify$;

COMMIT;
