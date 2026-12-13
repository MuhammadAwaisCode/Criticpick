-- Migration 07 rollback: only before writer activation and before reservations exist.
BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
    IF current_user <> 'postgres'
       OR pg_has_role('authenticator','cp_product_media_writer','MEMBER')
       OR EXISTS (SELECT 1 FROM auth.users WHERE role='cp_product_media_writer')
    THEN RAISE EXCEPTION 'Writer activation requires a separate recovery plan'; END IF;
END;
$guard$;

LOCK TABLE cp_product_media.writer_binding, cp_product_media.reservations IN ACCESS EXCLUSIVE MODE;
DO $guard$
BEGIN
    IF EXISTS (SELECT 1 FROM cp_product_media.writer_binding WHERE writer_id IS NOT NULL)
       OR EXISTS (SELECT 1 FROM cp_product_media.reservations)
    THEN RAISE EXCEPTION 'Writer binding or reservations exist; stop rollback'; END IF;
END;
$guard$;

DROP POLICY cp_product_media_writer_no_delete ON storage.objects;
DROP POLICY cp_product_media_writer_no_update ON storage.objects;
DROP POLICY cp_product_media_writer_insert ON storage.objects;
DROP POLICY cp_product_media_writer_read ON storage.objects;
DROP POLICY cp_product_media_writer_fence ON storage.objects;

REVOKE SELECT, INSERT ON storage.objects FROM cp_product_media_writer;
REVOKE USAGE ON SCHEMA public, storage FROM cp_product_media_writer;

DROP FUNCTION public.cp_media_writer_record_validation(text,jsonb,text);
DROP FUNCTION public.cp_media_writer_object_identity(text);
DROP FUNCTION public.cp_media_writer_path_allowed(text);
DROP FUNCTION public.cp_reserve_product_image(uuid,uuid);
DROP TABLE cp_product_media.reservations;
DROP TABLE cp_product_media.writer_binding;
DROP SCHEMA cp_product_media;

DO $verify$
BEGIN
    IF to_regnamespace('cp_product_media') IS NOT NULL
       OR has_any_column_privilege('cp_product_media_writer','storage.objects','SELECT,INSERT,UPDATE')
       OR has_table_privilege('cp_product_media_writer','storage.objects','DELETE,TRUNCATE')
       OR to_regprocedure('public.cp_reserve_product_image(uuid,uuid)') IS NOT NULL
       OR to_regprocedure('public.cp_media_writer_path_allowed(text)') IS NOT NULL
       OR to_regprocedure('public.cp_media_writer_object_identity(text)') IS NOT NULL
       OR to_regprocedure('public.cp_media_writer_record_validation(text,jsonb,text)') IS NOT NULL
    THEN RAISE EXCEPTION 'Migration 07 rollback verification failed'; END IF;
END;
$verify$;
COMMIT;
