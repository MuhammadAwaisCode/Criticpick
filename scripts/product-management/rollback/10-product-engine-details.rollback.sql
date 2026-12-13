BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;

DO $guard$
BEGIN
    IF EXISTS (
        SELECT 1 FROM cp_product_engine.details
    ) THEN
        RAISE EXCEPTION
            'Product details exist. Destructive rollback blocked';
    END IF;
END;
$guard$;

DROP FUNCTION public.cp_save_product_details(
    uuid,bigint,numeric,text[],text,
    boolean,numeric,text,numeric,numeric,numeric
);

DROP FUNCTION public.cp_get_product_details(uuid);

DROP TABLE cp_product_engine.details;

DROP SCHEMA cp_product_engine;

COMMIT;
