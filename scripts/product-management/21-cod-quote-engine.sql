BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.cp_checkout_build_quote_candidate_v1(
    p_revision uuid,
    p_customer_id uuid,
    p_address_id uuid,
    p_lines jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
    v_destination text;
    v_lines jsonb;
    v_totals jsonb;
BEGIN
    -- Private calculation only.
    -- Customer-facing authorization and quote
    -- persistence belong to the checkout RPC.

    IF p_customer_id IS NULL
       OR p_address_id IS NULL
       OR p_revision IS NULL
    THEN
        RAISE EXCEPTION 'Required checkout data missing';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.user_roles ur ON ur.user_id = p.id
        JOIN public.roles r ON r.id = ur.role_id
        WHERE p.id = p_customer_id
          AND p.status = 'active'
          AND r.name = 'customer'
    ) THEN
        RAISE EXCEPTION 'Active customer required'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.cp_checkout_pricing_revisions r
        JOIN public.cp_checkout_shipping_policies s
          ON s.revision_id = r.id
        WHERE r.id = p_revision
          AND r.currency = 'PKR'
          AND r.enabled IS FALSE
    ) THEN
        RAISE EXCEPTION 'Preview revision unavailable';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.currencies
        WHERE code = 'PKR'
          AND is_active IS TRUE
    ) THEN
        RAISE EXCEPTION 'PKR unavailable';
    END IF;

    SELECT lower(btrim(a.city))
    INTO v_destination
    FROM public.addresses a
    WHERE a.id = p_address_id
      AND a.user_id = p_customer_id
      AND lower(btrim(a.country_label)) IN ('pk','pakistan')
      AND length(btrim(a.name)) > 0
      AND length(btrim(a.phone)) > 0
      AND length(btrim(a.street)) > 0
      AND length(btrim(a.city)) BETWEEN 1 AND 100
      AND a.city !~ '[[:cntrl:]]';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Authorized Pakistan address required'
            USING ERRCODE = '42501';
    END IF;

    IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
    THEN
        RAISE EXCEPTION 'Invalid checkout lines';
    END IF;

    IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100
       OR octet_length(p_lines::text) > 32768
    THEN
        RAISE EXCEPTION 'Checkout line limit exceeded';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_lines) x
        WHERE jsonb_typeof(x) IS DISTINCT FROM 'object'
    ) THEN
        RAISE EXCEPTION 'Invalid checkout line object';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_lines) x
        WHERE (SELECT count(*) FROM jsonb_object_keys(x)) <> 2
           OR jsonb_typeof(x->'productId')
              IS DISTINCT FROM 'string'
           OR jsonb_typeof(x->'quantity')
              IS DISTINCT FROM 'number'
           OR x->>'productId' !~
             '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           OR x->>'quantity' !~ '^[1-9][0-9]?$'
    ) THEN
        RAISE EXCEPTION 'Invalid product or quantity';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_lines)
            AS x("productId" uuid, quantity integer)
        GROUP BY x."productId"
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Duplicate checkout product';
    END IF;

    -- Build trusted checkout lines.
    -- All financial values come from database records.

    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'product_id', p.id,
                'vendor_id', p.vendor_id,
                'warehouse_id', w.id,
                'origin_city', lower(btrim(w.city)),
                'unit_price_minor', (p.price * 100)::bigint,
                'quantity', x.quantity,
                'unit_weight_grams', t.unit_weight_grams,
                'tax_treatment', t.tax_treatment,
                'tax_rate_bps', t.tax_rate_bps
            )
            ORDER BY p.id
        ),
        '[]'::jsonb
    )
    INTO v_lines
    FROM jsonb_to_recordset(p_lines)
        AS x("productId" uuid, quantity integer)

    JOIN public.products p
      ON p.id = x."productId"

    JOIN public.inventory i
      ON i.product_id = p.id

    JOIN public.cp_checkout_product_terms t
      ON t.product_id = p.id
     AND t.vendor_id = p.vendor_id
     AND t.revision_id = p_revision

    JOIN public.vendor_warehouses w
      ON w.id = t.warehouse_id
     AND w.vendor_id = p.vendor_id

    JOIN cp_product_engine.details d
      ON d.product_id = p.id

    WHERE p.currency = 'PKR'
      AND p.is_approved IS TRUE
      AND p.vendor_id IS NOT NULL

      AND p.price BETWEEN 0.01 AND 99999999.99
      AND p.price = round(p.price,2)

      AND public.cp_public_product_visible(p.id)

      AND i.stock - i.reserved_quantity >= x.quantity

      AND w.is_active IS TRUE
      AND w.country_code = 'PK'
      AND length(btrim(w.city)) BETWEEN 1 AND 100
      AND w.city !~ '[[:cntrl:]]'

      AND d.weight > 0
      AND t.unit_weight_grams = CASE
          WHEN d.weight_unit = 'kg'
          THEN ceil(d.weight * 1000)
          WHEN d.weight_unit = 'g'
          THEN ceil(d.weight)
          ELSE NULL
      END

      -- Variant commerce remains disabled.
      AND NOT EXISTS (
          SELECT 1
          FROM cp_product_engine.variants v
          WHERE v.product_id = p.id
      );

    IF jsonb_array_length(v_lines)
       <> jsonb_array_length(p_lines)
    THEN
        RAISE EXCEPTION
            'Product, stock or pricing configuration unavailable';
    END IF;

    -- Existing tax and shipment calculation engine.

    v_totals :=
        public.cp_checkout_quote_totals_candidate(
            p_revision,
            v_destination,
            v_lines
        );

    RETURN v_totals || jsonb_build_object(
        'customer_id', p_customer_id,
        'address_id', p_address_id,
        'pricing_revision_id', p_revision,
        'payment_method', 'cod',
        'discount_minor', 0,
        'lines', v_lines
    );
END;
$function$;

REVOKE ALL ON FUNCTION
    public.cp_checkout_build_quote_candidate_v1(
        uuid,uuid,uuid,jsonb
    )
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, criticpick_order_executor,
     criticpick_customer_executor;

COMMIT;
