BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

-- This batch prepares actual parcel measurements and draft carrier settings.
-- It does not release or execute a booking.
DO $guard$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.postex_pickup_policy
        WHERE singleton AND NOT booking_enabled
          AND invoice_division IS NULL
    ) OR EXISTS (SELECT 1 FROM public.postex_booking_attempts)
       OR has_schema_privilege(
          'criticpick_order_executor','public','CREATE'
       )
       OR has_column_privilege(
          'criticpick_order_executor','public.postex_pickup_policy',
          'invoice_division','UPDATE'
       )
    THEN
        RAISE EXCEPTION 'Unexpected PostEx preparation baseline';
    END IF;
END;
$guard$;

ALTER TABLE public.postex_pickup_policy
ADD COLUMN booking_weight_unit text
CHECK (booking_weight_unit IN ('kg','g'));

GRANT UPDATE (booking_weight_unit,invoice_division)
ON public.postex_pickup_policy TO criticpick_order_executor;

CREATE TABLE public.postex_parcel_measurements (
    request_id uuid PRIMARY KEY
        REFERENCES public.postex_booking_plans(request_id)
        ON DELETE RESTRICT,
    packed_weight_grams integer NOT NULL
        CHECK (packed_weight_grams > 0),
    pieces integer NOT NULL CHECK (pieces BETWEEN 1 AND 99),
    revision integer NOT NULL CHECK (revision > 0),
    measured_by uuid NOT NULL REFERENCES auth.users(id)
        ON DELETE RESTRICT,
    measured_at timestamptz NOT NULL
);

ALTER TABLE public.postex_parcel_measurements
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.postex_parcel_measurements
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, criticpick_customer_executor,
     criticpick_order_executor;

GRANT SELECT, INSERT ON public.postex_parcel_measurements
TO criticpick_order_executor;

GRANT UPDATE (packed_weight_grams,pieces,revision,measured_by,measured_at)
ON public.postex_parcel_measurements TO criticpick_order_executor;

CREATE POLICY cp_postex_measurement_read
ON public.postex_parcel_measurements FOR SELECT
TO criticpick_order_executor USING (true);

CREATE POLICY cp_postex_measurement_insert
ON public.postex_parcel_measurements FOR INSERT
TO criticpick_order_executor WITH CHECK (true);

CREATE POLICY cp_postex_measurement_update
ON public.postex_parcel_measurements FOR UPDATE
TO criticpick_order_executor USING (true) WITH CHECK (true);

CREATE FUNCTION public.cp_admin_postex_parcel_context(p_request uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
DECLARE
    a uuid := public.cp_order_portal_actor('admin');
    result jsonb;
BEGIN
    IF a IS NULL OR p_request IS NULL THEN
        RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
    END IF;

    SELECT jsonb_build_object(
        'requestId', p.request_id,
        'policyRevision', cfg.revision,
        'weightUnit', cfg.booking_weight_unit,
        'invoiceDivision', cfg.invoice_division,
        'bookingEnabled', cfg.booking_enabled,
        'canConfigure', NOT cfg.booking_enabled
            AND NOT EXISTS (SELECT 1 FROM public.postex_booking_attempts),
        'canEdit', coalesce(
            NOT cfg.booking_enabled
            AND cfg.draft_mode='vendor'
            AND public.cp_postex_plan_eligible(r.id,a)
            AND public.cp_logistics_mapping_ready(r.warehouse_id)
            AND NOT EXISTS (
                SELECT 1 FROM public.postex_booking_attempts b
                WHERE b.request_id=p.request_id
            ),false
        ),
        'measurement', CASE WHEN m.request_id IS NULL THEN NULL
            ELSE jsonb_build_object(
                'revision',m.revision,
                'weightGrams',m.packed_weight_grams,
                'pieces',m.pieces,
                'measuredAt',m.measured_at
            )
        END
    ) INTO STRICT result
    FROM public.postex_booking_plans p
    JOIN public.order_logistics_requests r
      ON r.id=p.request_id AND r.order_id=p.order_id
    JOIN public.orders o ON o.id=p.order_id
    CROSS JOIN public.postex_pickup_policy cfg
    LEFT JOIN public.postex_parcel_measurements m
      ON m.request_id=p.request_id
    WHERE p.request_id=p_request AND cfg.singleton
      AND o.user_id<>a AND r.vendor_id<>a;

    RETURN result;
EXCEPTION WHEN no_data_found OR too_many_rows THEN
    RAISE EXCEPTION 'Proposal unavailable' USING ERRCODE='42501';
END;
$function$;

CREATE FUNCTION public.cp_admin_save_postex_parcel(
    p_request uuid,
    p_expected_revision integer,
    p_weight_grams integer,
    p_pieces integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
DECLARE
    a uuid := public.cp_order_portal_actor('admin');
    context jsonb;
    result jsonb;
BEGIN
    IF a IS NULL THEN
        RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
    END IF;

    IF p_request IS NULL
       OR p_expected_revision IS NULL
       OR p_expected_revision NOT BETWEEN 0 AND 2147483646
       OR p_weight_grams IS NULL OR p_weight_grams<=0
       OR p_pieces IS NULL OR p_pieces NOT BETWEEN 1 AND 99
    THEN
        RAISE EXCEPTION 'Invalid packed parcel measurement'
            USING ERRCODE='22023';
    END IF;

    -- The release row is shared-locked while preparation is saved.
    -- The existing hard release constraint is unchanged.
    PERFORM 1 FROM public.postex_pickup_policy
    WHERE singleton AND NOT booking_enabled FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Parcel preparation unavailable' USING ERRCODE='55000';
    END IF;

    context := public.cp_admin_postex_parcel_context(p_request);

    IF context->'canEdit' IS DISTINCT FROM 'true'::jsonb THEN
        RAISE EXCEPTION 'Parcel preparation unavailable' USING ERRCODE='55000';
    END IF;

    IF p_expected_revision=0 THEN
        INSERT INTO public.postex_parcel_measurements(
            request_id,packed_weight_grams,pieces,revision,measured_by,measured_at
        ) VALUES (
            p_request,p_weight_grams,p_pieces,1,a,clock_timestamp()
        )
        ON CONFLICT(request_id) DO NOTHING
        RETURNING jsonb_build_object(
            'requestId',request_id,'revision',revision,
            'weightGrams',packed_weight_grams,'pieces',pieces
        ) INTO result;
    ELSE
        UPDATE public.postex_parcel_measurements
        SET packed_weight_grams=p_weight_grams,
            pieces=p_pieces,
            revision=revision+1,
            measured_by=a,
            measured_at=clock_timestamp()
        WHERE request_id=p_request
          AND revision=p_expected_revision
        RETURNING jsonb_build_object(
            'requestId',request_id,'revision',revision,
            'weightGrams',packed_weight_grams,'pieces',pieces
        ) INTO result;
    END IF;

    IF result IS NULL THEN
        RAISE EXCEPTION 'Parcel measurement revision changed'
            USING ERRCODE='40001';
    END IF;

    RETURN result;
END;
$function$;

CREATE FUNCTION public.cp_admin_save_postex_carrier_draft(
    p_revision integer,
    p_weight_unit text,
    p_invoice_division integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
DECLARE
    a uuid := public.cp_order_portal_actor('admin');
    result jsonb;
BEGIN
    IF a IS NULL THEN
        RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
    END IF;

    IF p_revision IS NULL OR p_revision NOT BETWEEN 0 AND 2147483646
       OR p_weight_unit IS NULL OR p_weight_unit NOT IN ('kg','g')
       OR p_invoice_division IS NULL OR p_invoice_division NOT IN (0,1)
    THEN
        RAISE EXCEPTION 'Invalid carrier draft' USING ERRCODE='22023';
    END IF;

    -- Draft only. Existing attempts must never have their policy reinterpreted.
    UPDATE public.postex_pickup_policy cfg
    SET booking_weight_unit=p_weight_unit,
        invoice_division=p_invoice_division,
        revision=cfg.revision+1,
        updated_by=a,updated_at=clock_timestamp()
    WHERE cfg.singleton AND NOT cfg.booking_enabled
      AND cfg.revision=p_revision
      AND NOT EXISTS(SELECT 1 FROM public.postex_booking_attempts)
    RETURNING jsonb_build_object(
        'policyRevision',cfg.revision,
        'weightUnit',cfg.booking_weight_unit,
        'invoiceDivision',cfg.invoice_division,
        'bookingEnabled',cfg.booking_enabled
    ) INTO result;

    IF result IS NULL THEN
        RAISE EXCEPTION 'Carrier draft unavailable or changed'
            USING ERRCODE='40001';
    END IF;

    RETURN result;
END;
$function$;

-- The existing shipment-reader contract requires a persisted identity-matched
-- shipment. No reference lookup, tracking or carrier mutation is performed here.
CREATE FUNCTION public.cp_admin_postex_verified_shipment(p_request uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
DECLARE
    a uuid := public.cp_order_portal_actor('admin');
    result jsonb;
BEGIN
    IF a IS NULL OR p_request IS NULL THEN
        RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
    END IF;

    SELECT jsonb_build_object(
        'requestId',p.request_id,
        'id',s.id,
        'providerCode',c.provider_code,
        'identityMatched',true,
        'currency',s.currency,
        'reference',p.internal_reference,
        'trackingNumber',s.tracking_number,
        'totalMinor',(s.cod_amount*100)::bigint,
        'status',s.status
    ) INTO STRICT result
    FROM public.postex_booking_plans p
    JOIN public.order_logistics_requests r
      ON r.id=p.request_id AND r.order_id=p.order_id
    JOIN public.orders o ON o.id=p.order_id
    JOIN public.postex_booking_attempts j ON j.request_id=p.request_id
    JOIN public.shipments s
      ON s.order_id=o.id AND s.vendor_id=r.vendor_id
     AND s.warehouse_id=r.warehouse_id
     AND s.shipment_number=p.internal_reference
     AND s.tracking_number=j.tracking_number
    JOIN public.shipment_items si
      ON si.shipment_id=s.id AND si.order_id=o.id
     AND si.vendor_id=r.vendor_id AND si.order_item_id=r.order_item_id
     AND si.quantity=r.quantity
    JOIN public.courier_providers c ON c.id=s.courier_provider_id
    WHERE p.request_id=p_request
      AND o.user_id<>a AND r.vendor_id<>a
      AND p.internal_reference=('CP-'||replace(p_request::text,'-',''))
      AND j.state='identity_matched'
      AND c.provider_code='POSTEX' AND c.country_code='PK'
      AND s.currency='PKR' AND o.currency='PKR'
      AND s.cod_amount=o.total_amount
      AND s.cod_amount BETWEEN 0.01 AND 90071992547409.91
      AND s.cod_amount*100=trunc(s.cod_amount*100)
      AND s.tracking_number ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,149}$'
      AND s.booked_at IS NOT NULL
      AND s.status IN ('booked','picked_up','in_transit','out_for_delivery',
                       'delivered','delivery_failed','return_in_transit','returned');

    RETURN result;
EXCEPTION WHEN no_data_found THEN
    RETURN NULL;
WHEN too_many_rows THEN
    RAISE EXCEPTION 'Ambiguous verified shipment' USING ERRCODE='55000';
END;
$function$;

REVOKE ALL ON FUNCTION
    public.cp_admin_postex_parcel_context(uuid),
    public.cp_admin_save_postex_parcel(uuid,integer,integer,integer),
    public.cp_admin_save_postex_carrier_draft(integer,text,integer),
    public.cp_admin_postex_verified_shipment(uuid)
FROM PUBLIC, anon, authenticated, service_role, authenticator,
     criticpick_customer_executor;

GRANT EXECUTE ON FUNCTION
    public.cp_admin_postex_parcel_context(uuid),
    public.cp_admin_save_postex_parcel(uuid,integer,integer,integer),
    public.cp_admin_save_postex_carrier_draft(integer,text,integer),
    public.cp_admin_postex_verified_shipment(uuid)
TO authenticated;

GRANT CREATE ON SCHEMA public TO criticpick_order_executor;

ALTER FUNCTION public.cp_admin_postex_parcel_context(uuid)
OWNER TO criticpick_order_executor;
ALTER FUNCTION public.cp_admin_save_postex_parcel(uuid,integer,integer,integer)
OWNER TO criticpick_order_executor;
ALTER FUNCTION public.cp_admin_save_postex_carrier_draft(integer,text,integer)
OWNER TO criticpick_order_executor;
ALTER FUNCTION public.cp_admin_postex_verified_shipment(uuid)
OWNER TO criticpick_order_executor;

REVOKE CREATE ON SCHEMA public FROM criticpick_order_executor;

DO $verify$
BEGIN
    IF has_schema_privilege('criticpick_order_executor','public','CREATE')
       OR EXISTS (
           SELECT 1 FROM public.postex_pickup_policy WHERE booking_enabled
       )
    THEN
        RAISE EXCEPTION 'PostEx preparation security verification failed';
    END IF;
END;
$verify$;

COMMIT;
