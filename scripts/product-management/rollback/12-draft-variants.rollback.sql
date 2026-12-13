BEGIN;

SET LOCAL search_path = pg_catalog,pg_temp;

LOCK TABLE public.products
IN SHARE ROW EXCLUSIVE MODE;

DO $guard$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM cp_product_engine.variant_sets
    ) THEN
        RAISE EXCEPTION
            'Variant history exists. Destructive rollback blocked';
    END IF;
END;
$guard$;

DROP TRIGGER cp_variant_publication_guard
ON public.products;

DROP FUNCTION
    public.cp_block_unready_variant_publication();

DROP FUNCTION
    public.cp_save_draft_variants(uuid,bigint,jsonb);

DROP FUNCTION
    public.cp_get_draft_variants(uuid);

DROP TABLE cp_product_engine.variants;

DROP TABLE cp_product_engine.variant_sets;

COMMIT;
