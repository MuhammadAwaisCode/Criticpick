BEGIN;

SET LOCAL search_path = pg_catalog,pg_temp;

LOCK TABLE public.products
IN SHARE ROW EXCLUSIVE MODE;

DO $guard$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM cp_product_media.replacements
    )
    THEN
        RAISE EXCEPTION
            'Replacement history exists. Unsafe rollback blocked';
    END IF;
END;
$guard$;

DROP TRIGGER cp_guard_replacement_attachment
ON public.product_images;

DROP FUNCTION public.cp_guard_replacement_attachment();

DROP FUNCTION
    public.cp_complete_image_replacement(uuid,uuid,uuid);

DROP FUNCTION
    public.cp_reserve_image_replacement(uuid,uuid,uuid);

DROP TABLE cp_product_media.replacements;

COMMIT;
