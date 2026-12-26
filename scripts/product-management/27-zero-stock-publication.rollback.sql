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

    v_pattern := $pattern$v_inventory_valid[[:space:]]+:=[[:space:]]+COALESCE\([[:space:]]+v_inventory\.product_id[[:space:]]+=[[:space:]]+p_product_id[[:space:]]+AND[[:space:]]+v_inventory\.stock[[:space:]]+>=[[:space:]]+0[[:space:]]+AND[[:space:]]+v_inventory\.reserved_quantity[[:space:]]+>=[[:space:]]+0[[:space:]]+AND[[:space:]]+v_inventory\.stock[[:space:]]+>=[[:space:]]+v_inventory\.reserved_quantity[[:space:]]+AND[[:space:]]+v_inventory\.low_stock_threshold[[:space:]]+>=[[:space:]]+0,[[:space:]]+false[[:space:]]+\);$pattern$;
    v_new := $new$v_inventory_valid := COALESCE(
        v_inventory.stock > v_inventory.reserved_quantity,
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

    v_pattern := $pattern$in_stock[[:space:]]+=[[:space:]]+EXISTS[[:space:]]+\([[:space:]]+SELECT[[:space:]]+1[[:space:]]+FROM[[:space:]]+public\.inventory[[:space:]]+i[[:space:]]+WHERE[[:space:]]+i\.product_id[[:space:]]+=[[:space:]]+p_product_id[[:space:]]+AND[[:space:]]+i\.stock[[:space:]]+>[[:space:]]+i\.reserved_quantity[[:space:]]+\),$pattern$;
    v_new := $new$in_stock = true,$new$;

    SELECT COUNT(*) INTO v_matches
    FROM regexp_matches(v_definition, v_pattern, 'gi');

    IF v_matches <> 1 THEN
        RAISE EXCEPTION 'Unexpected definition: public.set_product_publication(uuid,boolean,text)';
    END IF;

    EXECUTE regexp_replace(v_definition, v_pattern, v_new, 'i');

END;
$patch$;

COMMIT;
