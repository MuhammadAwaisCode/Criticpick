BEGIN;

SET LOCAL search_path = pg_catalog,pg_temp;

LOCK TABLE cp_product_media.retired_images
IN SHARE ROW EXCLUSIVE MODE;

DO $guard$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM cp_product_media.retired_images
        WHERE reason = 'expired_upload'
    ) THEN
        RAISE EXCEPTION
            'Abandoned upload history exists. Unsafe rollback blocked';
    END IF;
END;
$guard$;

DROP FUNCTION public.cp_retire_expired_uploads();

DROP INDEX cp_product_media.cp_media_reservation_expiry_idx;

ALTER TABLE cp_product_media.retired_images
DROP CONSTRAINT cp_retirement_reason_check;

ALTER TABLE cp_product_media.retired_images
DROP COLUMN reason;

ALTER TABLE cp_product_media.retired_images
ALTER COLUMN image_id SET NOT NULL;

COMMIT;
