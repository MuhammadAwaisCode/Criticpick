BEGIN;

DO $guard$
BEGIN
    LOCK TABLE
        public.cp_checkout_pricing_revisions,
        public.cp_checkout_shipping_policies,
        public.cp_checkout_shipping_rates,
        public.cp_checkout_product_terms
    IN ACCESS EXCLUSIVE MODE;

    IF EXISTS (
        SELECT 1
        FROM public.cp_checkout_shipping_policies
        WHERE revision_id <>
          'f8af947e-879f-4733-9895-6097fb7867cc'
    )
    OR EXISTS (
        SELECT 1
        FROM public.cp_checkout_shipping_rates
        WHERE revision_id =
          'f8af947e-879f-4733-9895-6097fb7867cc'
    )
    OR EXISTS (
        SELECT 1
        FROM public.cp_checkout_product_terms
        WHERE revision_id =
          'f8af947e-879f-4733-9895-6097fb7867cc'
    )
    OR NOT EXISTS (
        SELECT 1
        FROM public.cp_checkout_shipping_policies p
        JOIN public.cp_checkout_pricing_revisions r
          ON r.id = p.revision_id
        WHERE r.id =
          'f8af947e-879f-4733-9895-6097fb7867cc'
          AND r.enabled IS FALSE
          AND p.base_weight_grams = 1000
          AND p.base_fee_minor = 25000
          AND p.additional_weight_grams = 1000
          AND p.additional_fee_minor = 15000
    )
    THEN
        RAISE EXCEPTION
            'Configured shipping policy; rollback blocked';
    END IF;
END;
$guard$;

DROP FUNCTION public.cp_checkout_prepare_shipping_route_v1(
    uuid,text,text,integer
);

DROP TABLE public.cp_checkout_shipping_policies;

DELETE FROM public.cp_checkout_pricing_revisions
WHERE id = 'f8af947e-879f-4733-9895-6097fb7867cc';

COMMIT;
