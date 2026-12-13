-- PM-10A.1: prevent canonical self-approval. Review before applying.
BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p
        WHERE p.oid = to_regprocedure('public.set_product_publication(uuid,boolean,text)')
          AND pg_get_userbyid(p.proowner) = 'criticpick_publication_executor'
          AND encode(sha256(convert_to(btrim(replace(pg_get_functiondef(p.oid), chr(13) || chr(10), chr(10)), chr(10)), 'UTF8')), 'hex') = '783c5ed042fe99b7999811224f26fadce09eda1c5ab43b4c8b94ff41f6f9de27'
    ) THEN
        RAISE EXCEPTION 'Publication function differs from reviewed baseline; stop and review';
    END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.set_product_publication(p_product_id uuid, p_publish boolean, p_expected_review_token text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
    v_actor uuid;
    v_product public.products%ROWTYPE;
    v_readiness jsonb;
    v_timestamp timestamptz := clock_timestamp();
BEGIN
    v_actor := public.cp_vendor_review_actor();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION
            'Active superadmin with MFA required'
            USING ERRCODE = '42501';
    END IF;

    IF p_publish IS NULL THEN
        RAISE EXCEPTION 'Publication decision required';
    END IF;

    -- Lock against concurrent product changes.

    SELECT *
    INTO v_product
    FROM public.products
    WHERE id = p_product_id
      AND vendor_id IS NOT NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Managed product not found';
    END IF;

    -- Recheck the administrator after obtaining the lock.

    IF public.cp_vendor_review_actor()
       IS DISTINCT FROM v_actor
    THEN
        RAISE EXCEPTION
            'Administrator authorization changed'
            USING ERRCODE = '42501';
    END IF;

    IF p_publish THEN

        IF v_product.vendor_id = v_actor THEN
            RAISE EXCEPTION 'Independent administrator required'
                USING ERRCODE = '42501';
        END IF;

        IF v_product.is_approved IS NOT FALSE THEN
            RAISE EXCEPTION 'Product is not an editable draft';
        END IF;

        v_readiness :=
            public.get_product_publication_readiness(
                p_product_id
            );

        IF (v_readiness->>'ready')
           IS DISTINCT FROM 'true'
        THEN
            RAISE EXCEPTION 'Product is not ready for publication';
        END IF;

        IF p_expected_review_token
           IS DISTINCT FROM
               (v_readiness->>'review_token')
        THEN
            RAISE EXCEPTION
                'Product changed; administrator review required'
                USING ERRCODE = '40001';
        END IF;

        UPDATE public.products
        SET
            is_approved = true,
            in_stock = true,
            published_at = v_timestamp,
            published_by = v_actor
        WHERE id = p_product_id;

        INSERT INTO public.product_publication_events (
            product_id,
            vendor_id,
            actor_id,
            action,
            review_token
        )
        VALUES (
            p_product_id,
            v_product.vendor_id,
            v_actor,
            'published',
            p_expected_review_token
        );

        RETURN jsonb_build_object(
            'product_id',p_product_id,
            'status','published',
            'published_at',v_timestamp
        );

    ELSE

        IF p_expected_review_token IS NOT NULL THEN
            RAISE EXCEPTION
                'Review token not required for withdrawal';
        END IF;

        IF v_product.is_approved IS NOT TRUE THEN
            RAISE EXCEPTION 'Product is not published';
        END IF;

        UPDATE public.products
        SET
            is_approved = false,
            in_stock = false
        WHERE id = p_product_id;

        INSERT INTO public.product_publication_events (
            product_id,
            vendor_id,
            actor_id,
            action,
            review_token
        )
        VALUES (
            p_product_id,
            v_product.vendor_id,
            v_actor,
            'withdrawn',
            NULL
        );

        RETURN jsonb_build_object(
            'product_id',p_product_id,
            'status','withdrawn',
            'withdrawn_at',v_timestamp
        );

    END IF;
END;
$function$;

COMMIT;
