-- Separate operator action after verification of real rates, terms, pickup and fulfillment.
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE public.cp_checkout_pricing_revisions IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF NOT EXISTS(
 SELECT FROM public.cp_checkout_product_terms t
 JOIN public.vendor_warehouses w ON w.id=t.warehouse_id AND w.vendor_id=t.vendor_id
 JOIN public.warehouse_courier_mappings m ON m.warehouse_id=w.id
 JOIN public.courier_providers b ON b.id=m.courier_provider_id
 JOIN public.cp_checkout_shipping_rates r ON r.revision_id=t.revision_id AND r.origin_city=lower(btrim(w.city))
 WHERE t.revision_id='f8af947e-879f-4733-9895-6097fb7867cc' AND w.is_active AND w.country_code='PK'
 AND m.is_active AND m.registration_status='registered' AND m.registered_at<=now()
 AND btrim(m.pickup_address_code)<>'' AND b.provider_code='POSTEX' AND b.is_active AND b.supports_cod
 AND b.country_code='PK' AND r.max_weight_grams>=t.unit_weight_grams)
 THEN RAISE EXCEPTION 'No configured COD route with registered pickup and terms'; END IF;
END $$;
ALTER TABLE public.cp_checkout_pricing_revisions DROP CONSTRAINT cp_checkout_pricing_revisions_enabled_check;
CREATE UNIQUE INDEX cp_one_live_pkr ON public.cp_checkout_pricing_revisions(currency) WHERE enabled;
UPDATE public.cp_checkout_pricing_revisions SET enabled=true WHERE id='f8af947e-879f-4733-9895-6097fb7867cc';
COMMIT;
