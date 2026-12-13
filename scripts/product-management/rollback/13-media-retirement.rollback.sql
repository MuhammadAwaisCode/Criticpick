BEGIN;

SET LOCAL search_path = pg_catalog,pg_temp;

LOCK TABLE public.product_images
IN SHARE ROW EXCLUSIVE MODE;

DO $guard$
BEGIN
    IF EXISTS (
        SELECT 1 FROM cp_product_media.retired_images
    )
    THEN
        RAISE EXCEPTION
            'Retirement history exists. Unsafe rollback blocked';
    END IF;
END;
$guard$;

DROP POLICY cp_retired_product_image_fence
ON storage.objects;

DROP TRIGGER cp_guard_product_image_attachment
ON public.product_images;

DROP TRIGGER cp_retire_product_image
ON public.product_images;

DROP FUNCTION public.cp_guard_product_image_attachment();

DROP FUNCTION public.cp_retire_deleted_product_image();

DROP FUNCTION public.cp_product_image_retired(text);

DROP INDEX public.cp_private_image_path_unique;

DROP TABLE cp_product_media.retired_images;

COMMIT;
