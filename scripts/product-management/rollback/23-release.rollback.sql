BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE public.cp_checkout_pricing_revisions IN ACCESS EXCLUSIVE MODE;
UPDATE public.cp_checkout_pricing_revisions SET enabled=false WHERE id='f8af947e-879f-4733-9895-6097fb7867cc';
ALTER TABLE public.cp_checkout_pricing_revisions ADD CONSTRAINT cp_checkout_pricing_revisions_enabled_check CHECK(NOT enabled);
DROP INDEX public.cp_one_live_pkr;
COMMIT;
