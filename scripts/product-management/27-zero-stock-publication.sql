BEGIN;

SET LOCAL lock_timeout = '5s';

DO $patch$
DECLARE
    v_definition text;
    v_pattern text;
    v_new text;
    v_matches integer;
BEGIN
    SELECT pg_get_functiondef('public.get_product_publication_readiness(uuid)'::regprocedure)
    INTO v_definition;

    v_pattern := $pattern$v_inventory_valid[[:space:]]*:=[[:space:]]*COALESCE[[:space:]]*\([[:space:]]*v_inventory\.stock[[:space:]]*>[[:space:]]*v_inventory\.reserved_quantity[[:space:]]*,[[:space:]]*false[[:space:]]*\)[[:space:]]*;$pattern$;
    v_new := $new$v_inventory_valid := COALESCE(
        v_inventory.product_id = p_product_id
        AND v_inventory.stock >= 0
        AND v_inventory.reserved_quantity >= 0
        AND v_inventory.stock >= v_inventory.reserved_quantity
        AND v_inventory.low_stock_threshold >= 0,
        false
    );$new$;

    SELECT COUNT(*) INTO v_matches
    FROM regexp_matches(v_definition, v_pattern, 'gi');

    IF v_matches <> 1 THEN
        RAISE EXCEPTION 'Unexpected definition: public.get_product_publication_readiness(uuid)';
    END IF;

    EXECUTE regexp_replace(v_definition, v_pattern, v_new, 'i');

    SELECT pg_get_functiondef('public.set_product_publication(uuid,boolean,text)'::regprocedure)
    INTO v_definition;

    v_pattern := $pattern$in_stock[[:space:]]*=[[:space:]]*true[[:space:]]*,$pattern$;
    v_new := $new$in_stock = EXISTS (
        SELECT 1
        FROM public.inventory i
        WHERE i.product_id = p_product_id
          AND i.stock > i.reserved_quantity
    ),$new$;

    SELECT COUNT(*) INTO v_matches
    FROM regexp_matches(v_definition, v_pattern, 'gi');

    IF v_matches <> 1 THEN
        RAISE EXCEPTION 'Unexpected definition: public.set_product_publication(uuid,boolean,text)';
    END IF;

    EXECUTE regexp_replace(v_definition, v_pattern, v_new, 'i');

END;
$patch$;

COMMIT;
