BEGIN;

DO $guard$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM cp_product_engine.official_store
    ) THEN
        RAISE EXCEPTION
            'Official store configured; rollback blocked';
    END IF;
END;
$guard$;

DROP FUNCTION public.cp_public_official_storefront();

DROP TABLE cp_product_engine.official_store;

COMMIT;
