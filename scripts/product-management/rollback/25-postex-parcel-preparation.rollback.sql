BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

LOCK TABLE public.postex_pickup_policy,
    public.postex_parcel_measurements,
    public.postex_booking_attempts IN ACCESS EXCLUSIVE MODE;

DO $guard$
BEGIN
    IF EXISTS (SELECT 1 FROM public.postex_parcel_measurements)
       OR EXISTS (SELECT 1 FROM public.postex_booking_attempts)
       OR EXISTS (
           SELECT 1 FROM public.postex_pickup_policy
           WHERE booking_enabled OR booking_weight_unit IS NOT NULL
             OR invoice_division IS NOT NULL
       )
    THEN
        RAISE EXCEPTION 'Configured parcel preparation; rollback blocked';
    END IF;
END;
$guard$;

DROP FUNCTION public.cp_admin_save_postex_parcel(uuid,integer,integer,integer);
DROP FUNCTION public.cp_admin_save_postex_carrier_draft(integer,text,integer);
DROP FUNCTION public.cp_admin_postex_parcel_context(uuid);
DROP FUNCTION public.cp_admin_postex_verified_shipment(uuid);
DROP TABLE public.postex_parcel_measurements;
REVOKE UPDATE (booking_weight_unit,invoice_division)
ON public.postex_pickup_policy FROM criticpick_order_executor;
ALTER TABLE public.postex_pickup_policy DROP COLUMN booking_weight_unit;
COMMIT;
