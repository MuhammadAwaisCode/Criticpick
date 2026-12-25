BEGIN;

SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
    IF NOT has_column_privilege(
        'criticpick_order_executor',
        'public.postex_booking_attempts',
        'request_id',
        'SELECT'
    ) THEN
        RAISE EXCEPTION
            'Required booking-attempt read permission missing';
    END IF;
END;
$guard$;

CREATE FUNCTION public.cp_admin_postex_dispatch_preview(
    p_request uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
    v_actor uuid;
    v_order public.orders%ROWTYPE;
    v_policy public.postex_pickup_policy%ROWTYPE;
    v_lines jsonb;
    v_count bigint;
    v_booking boolean;
    v_eligible boolean;
BEGIN
    v_actor := public.cp_order_portal_actor('admin');

    IF v_actor IS NULL OR p_request IS NULL THEN
        RAISE EXCEPTION 'Access denied'
            USING ERRCODE = '42501';
    END IF;

    SELECT o.*
    INTO v_order
    FROM public.order_logistics_requests r
    JOIN public.orders o
      ON o.id = r.order_id
    JOIN public.order_items i
      ON i.id = r.order_item_id
     AND i.order_id = o.id
     AND i.vendor_id = r.vendor_id
    WHERE r.id = p_request
      AND r.request_kind = 'dispatch'
      AND r.status = 'requested'
      AND r.case_id IS NULL
      AND o.user_id <> v_actor
      AND NOT EXISTS (
          SELECT 1
          FROM public.order_items x
          WHERE x.order_id = o.id
            AND x.vendor_id = v_actor
      );

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dispatch request unavailable'
            USING ERRCODE = '42501';
    END IF;

    SELECT *
    INTO v_policy
    FROM public.postex_pickup_policy
    WHERE singleton IS TRUE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pickup policy unavailable';
    END IF;

    SELECT count(*)
    INTO v_count
    FROM public.order_items
    WHERE order_id = v_order.id;

    IF v_count NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'Unsupported order item count';
    END IF;

    v_booking := EXISTS (
        SELECT 1
        FROM public.postex_booking_attempts b
        JOIN public.order_logistics_requests r
          ON r.id = b.request_id
        WHERE r.order_id = v_order.id
    )
    OR EXISTS (
        SELECT 1
        FROM public.shipments s
        WHERE s.order_id = v_order.id
    )
    OR EXISTS (
        SELECT 1
        FROM public.shipment_items s
        WHERE s.order_id = v_order.id
    );

    v_eligible := (
        v_order.currency = 'PKR'
        AND v_order.payment_method = 'cod'
        AND v_order.payment_status = 'unpaid'
        AND v_order.status IN (
            'pending','confirmed','processing'
        )
        AND v_order.checkout_request_id IS NOT NULL
        AND v_order.cancelled_at IS NULL
        AND v_order.fulfilled_at IS NULL
        AND v_order.total_amount > 0
        AND NOT v_booking
    );

    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'itemId', i.id,
                'orderId', i.order_id,
                'vendorId', i.vendor_id,
                'quantity', i.quantity,
                'currency', i.currency,
                'subtotal', i.total_price::text,
                'inventoryState', i.inventory_state,
                'allocatedQuantity', i.allocated_quantity,
                'itemStatus', i.status,

                'requestCount',
                    CASE
                        WHEN r.case_id IS NULL
                        THEN coalesce(r.request_count,0)
                        ELSE 0
                    END,

                'requestId', r.id,
                'requestQuantity', r.quantity,
                'requestVendorId', r.vendor_id,
                'requestOrderId', r.order_id,

                'warehouseId', r.warehouse_id,
                'warehouseVendorId', w.vendor_id,

                'warehouseReady', coalesce(
                    w.is_active
                    AND w.country_code = 'PK',
                    false
                ),

                'vendorActive', coalesce(
                    v.is_approved
                    AND v.account_status = 'active'
                    AND v.user_id = v.id,
                    false
                ),

                'mappingReady',
                    CASE
                        WHEN r.warehouse_id IS NOT NULL
                        THEN public.cp_logistics_mapping_ready(
                            r.warehouse_id
                        )
                        ELSE false
                    END
            )
            ORDER BY i.id
        ),
        '[]'::jsonb
    )
    INTO v_lines

    FROM public.order_items i

    LEFT JOIN LATERAL (
        SELECT
            q.*,
            count(*) OVER () AS request_count
        FROM public.order_logistics_requests q
        WHERE q.order_item_id = i.id
          AND q.request_kind = 'dispatch'
          AND q.status = 'requested'
        ORDER BY q.id
        LIMIT 1
    ) r ON true

    LEFT JOIN public.vendor_warehouses w
      ON w.id = r.warehouse_id

    LEFT JOIN public.vendors v
      ON v.id = i.vendor_id

    WHERE i.order_id = v_order.id;

    RETURN jsonb_build_object(
        'requestId', p_request,
        'orderId', v_order.id,
        'currency', v_order.currency,
        'paymentMethod', v_order.payment_method,
        'paymentStatus', v_order.payment_status,
        'orderStatus', v_order.status,
        'orderEligible', coalesce(v_eligible,false),
        'bookingExists', v_booking,
        'pickupMode', v_policy.draft_mode,
        'bookingEnabled', v_policy.booking_enabled,
        'subtotal', v_order.subtotal::text,
        'shipping', v_order.shipping_fee::text,
        'tax', v_order.tax_amount::text,
        'discount', v_order.discount_amount::text,
        'total', v_order.total_amount::text,
        'itemCount', v_count,
        'lines', v_lines
    );
END;
$function$;

REVOKE ALL ON FUNCTION
    public.cp_admin_postex_dispatch_preview(uuid)
FROM PUBLIC, anon, authenticated, service_role,
     authenticator, criticpick_customer_executor;

GRANT EXECUTE ON FUNCTION
    public.cp_admin_postex_dispatch_preview(uuid)
TO authenticated;

DO $schema_guard$
BEGIN
    IF has_schema_privilege(
        'criticpick_order_executor',
        'public',
        'CREATE'
    ) THEN
        RAISE EXCEPTION
            'Unexpected existing schema CREATE permission';
    END IF;
END;
$schema_guard$;

GRANT CREATE ON SCHEMA public
TO criticpick_order_executor;

ALTER FUNCTION public.cp_admin_postex_dispatch_preview(uuid)
OWNER TO criticpick_order_executor;

REVOKE CREATE ON SCHEMA public
FROM criticpick_order_executor;

DO $schema_verify$
BEGIN
    IF has_schema_privilege(
        'criticpick_order_executor',
        'public',
        'CREATE'
    ) THEN
        RAISE EXCEPTION
            'Temporary permission was not revoked';
    END IF;
END;
$schema_verify$;

COMMIT;
