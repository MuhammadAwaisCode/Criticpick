BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;

DO $guard$
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Expected postgres role';
    END IF;

    UPDATE cp_product_media.writer_binding
    SET writer_id = NULL
    WHERE singleton IS TRUE
      AND writer_id = 'efc79c0e-9151-430d-987c-dc090c4e9b66';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Unexpected writer binding';
    END IF;
END;
$guard$;

REVOKE cp_product_media_writer FROM authenticator;

COMMIT;
