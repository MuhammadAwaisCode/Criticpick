BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.cp_checkout_shipping_policies (
    revision_id uuid PRIMARY KEY
        REFERENCES public.cp_checkout_pricing_revisions(id)
        ON DELETE RESTRICT,

    base_weight_grams integer NOT NULL
        CHECK (base_weight_grams > 0),

    base_fee_minor bigint NOT NULL
        CHECK (
            base_fee_minor BETWEEN 0 AND 9007199254740991
        ),

    additional_weight_grams integer NOT NULL
        CHECK (additional_weight_grams > 0),

    additional_fee_minor bigint NOT NULL
        CHECK (
            additional_fee_minor BETWEEN 0 AND 9007199254740991
        )
);

ALTER TABLE public.cp_checkout_shipping_policies
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.cp_checkout_shipping_policies
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, criticpick_order_executor;

-- Approved policy, initially disabled.

INSERT INTO public.cp_checkout_pricing_revisions (
    id,
    currency,
    enabled,
    created_at
)
VALUES (
    'f8af947e-879f-4733-9895-6097fb7867cc',
    'PKR',
    false,
    clock_timestamp()
);

INSERT INTO public.cp_checkout_shipping_policies (
    revision_id,
    base_weight_grams,
    base_fee_minor,
    additional_weight_grams,
    additional_fee_minor
)
VALUES (
    'f8af947e-879f-4733-9895-6097fb7867cc',
    1000,
    25000,
    1000,
    15000
);

-- Administrative configuration only.
-- Call only for confirmed serviceable routes.

CREATE FUNCTION public.cp_checkout_prepare_shipping_route_v1(
    p_revision uuid,
    p_origin text,
    p_destination text,
    p_max_weight_grams integer
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
    v_policy public.cp_checkout_shipping_policies%ROWTYPE;
    v_origin text := lower(btrim(p_origin));
    v_destination text := lower(btrim(p_destination));
    v_steps integer;
    v_count integer;
BEGIN
    IF p_revision IS NULL
       OR v_origin IS NULL
       OR v_destination IS NULL
       OR char_length(v_origin) NOT BETWEEN 1 AND 100
       OR char_length(v_destination) NOT BETWEEN 1 AND 100
       OR p_origin ~ '[[:cntrl:]]'
       OR p_destination ~ '[[:cntrl:]]'
       OR p_max_weight_grams IS NULL
       OR p_max_weight_grams <= 0
    THEN
        RAISE EXCEPTION 'Invalid shipping route';
    END IF;

    SELECT p.*
    INTO v_policy
    FROM public.cp_checkout_shipping_policies p
    JOIN public.cp_checkout_pricing_revisions r
      ON r.id = p.revision_id
    WHERE p.revision_id = p_revision
      AND r.currency = 'PKR'
      AND r.enabled IS FALSE
    FOR UPDATE OF r,p;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Disabled shipping revision required';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.cp_checkout_shipping_rates
        WHERE revision_id = p_revision
          AND origin_city = v_origin
          AND destination_city = v_destination
    ) THEN
        RAISE EXCEPTION
            'Shipping route already configured';
    END IF;

    v_steps := ceil(
        greatest(
            p_max_weight_grams -
            v_policy.base_weight_grams,
            0
        )::numeric /
        v_policy.additional_weight_grams
    )::integer;

    IF v_steps > 1000
       OR v_policy.base_fee_minor::numeric +
          v_steps::numeric *
          v_policy.additional_fee_minor
          > 9007199254740991
    THEN
        RAISE EXCEPTION 'Shipping schedule exceeds limit';
    END IF;

    INSERT INTO public.cp_checkout_shipping_rates (
        revision_id,
        origin_city,
        destination_city,
        max_weight_grams,
        fee_minor
    )
    SELECT
        p_revision,
        v_origin,
        v_destination,
        least(
            p_max_weight_grams::bigint,
            v_policy.base_weight_grams::bigint +
            n::bigint *
            v_policy.additional_weight_grams
        )::integer,
        (
            v_policy.base_fee_minor::numeric +
            n::numeric *
            v_policy.additional_fee_minor
        )::bigint
    FROM generate_series(0,v_steps) AS g(n);

    GET DIAGNOSTICS v_count = ROW_COUNT;

    RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION
    public.cp_checkout_prepare_shipping_route_v1(
        uuid,text,text,integer
    )
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, criticpick_order_executor;

COMMIT;
