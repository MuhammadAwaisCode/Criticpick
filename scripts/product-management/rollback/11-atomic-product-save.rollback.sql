BEGIN;

DO $guard$
BEGIN
    IF EXISTS (
        SELECT 1 FROM cp_product_engine.save_requests
    ) THEN
        RAISE EXCEPTION
            'Save history exists. Destructive rollback blocked';
    END IF;
END;
$guard$;

DROP FUNCTION public.cp_save_complete_product(
    uuid,uuid,bigint,uuid,text,text,numeric,
    text,text,numeric,text[],text,boolean,
    numeric,text,numeric,numeric,numeric
);

DROP FUNCTION public.cp_get_complete_product(uuid);

DROP TABLE cp_product_engine.save_requests;

COMMIT;
