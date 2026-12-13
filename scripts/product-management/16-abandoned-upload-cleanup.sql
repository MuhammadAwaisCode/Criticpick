BEGIN;

SET LOCAL search_path = pg_catalog,pg_temp;
SET LOCAL lock_timeout = '5s';

ALTER TABLE cp_product_media.retired_images
ALTER COLUMN image_id DROP NOT NULL;

ALTER TABLE cp_product_media.retired_images
ADD COLUMN reason text NOT NULL DEFAULT 'removed';

ALTER TABLE cp_product_media.retired_images
ADD CONSTRAINT cp_retirement_reason_check
CHECK (
    (reason = 'removed' AND image_id IS NOT NULL)
    OR
    (reason = 'expired_upload' AND image_id IS NULL)
);

CREATE INDEX cp_media_reservation_expiry_idx
ON cp_product_media.reservations(expires_at,path);


CREATE FUNCTION public.cp_retire_expired_uploads()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
DECLARE
    v_row record;
    v_count integer := 0;
BEGIN
    IF cp_product_media.cleanup_actor()
       IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Cleanup worker required'
            USING ERRCODE = '42501';
    END IF;

    FOR v_row IN
        SELECT r.path,r.product_id
        FROM cp_product_media.reservations r
        JOIN public.products p
          ON p.id = r.product_id
        WHERE r.expires_at <= now() - interval '1 hour'

          AND r.path COLLATE "C" ~
          '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/){2}[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]webp$'

          AND split_part(r.path,'/',1) = p.vendor_id::text
          AND split_part(r.path,'/',2) = p.id::text

          AND NOT EXISTS (
              SELECT 1
              FROM public.product_images i
              WHERE i.storage_bucket = 'product-image-drafts'
                AND i.storage_path = r.path
          )

          AND NOT EXISTS (
              SELECT 1
              FROM cp_product_media.retired_images d
              WHERE d.storage_path = r.path
          )

        ORDER BY r.expires_at,r.path
        LIMIT 20

    LOOP

        PERFORM 1
        FROM public.products
        WHERE id = v_row.product_id
        FOR NO KEY UPDATE SKIP LOCKED;

        IF NOT FOUND THEN
            CONTINUE;
        END IF;

        PERFORM pg_advisory_xact_lock(
            hashtextextended(
                'cp_retired_image:' || v_row.path,0
            )
        );

        IF EXISTS (
            SELECT 1
            FROM cp_product_media.reservations r
            WHERE r.path = v_row.path
              AND r.product_id = v_row.product_id
              AND r.expires_at <=
                  clock_timestamp() - interval '1 hour'
        )

        AND NOT EXISTS (
            SELECT 1
            FROM public.product_images i
            WHERE i.storage_bucket = 'product-image-drafts'
              AND i.storage_path = v_row.path
        )

        THEN
            INSERT INTO cp_product_media.retired_images (
                storage_path,
                product_id,
                image_id,
                reason,
                retired_at,
                cleanup_after
            )
            VALUES (
                v_row.path,
                v_row.product_id,
                NULL,
                'expired_upload',
                clock_timestamp(),
                clock_timestamp() + interval '1 hour'
            )
            ON CONFLICT (storage_path) DO NOTHING;

            IF FOUND THEN
                v_count := v_count + 1;
            END IF;
        END IF;

    END LOOP;

    RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION
    public.cp_retire_expired_uploads()
FROM PUBLIC,anon,authenticated,service_role,
     authenticator,cp_product_media_writer;

GRANT EXECUTE ON FUNCTION
    public.cp_retire_expired_uploads()
TO cp_product_media_writer;

COMMIT;
