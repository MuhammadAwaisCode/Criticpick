BEGIN;

SET LOCAL search_path = pg_catalog,pg_temp;
SET LOCAL lock_timeout = '5s';


-- Track replacement requests privately.

CREATE TABLE cp_product_media.replacements (
    storage_path text PRIMARY KEY,
    product_id uuid NOT NULL,
    vendor_id uuid NOT NULL,
    old_image_id uuid NOT NULL,
    new_image_id uuid UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz,

    CHECK (
        (new_image_id IS NULL AND completed_at IS NULL)
        OR
        (new_image_id IS NOT NULL AND completed_at IS NOT NULL)
    )
);

ALTER TABLE cp_product_media.replacements
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON cp_product_media.replacements
FROM PUBLIC,anon,authenticated,service_role,
     authenticator,cp_product_media_writer;

CREATE INDEX cp_replacement_product_idx
ON cp_product_media.replacements(product_id);


-- Reserve a replacement without removing the old image.

CREATE FUNCTION public.cp_reserve_image_replacement(
    p_product_id uuid,
    p_old_image_id uuid,
    p_upload_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_path text;
    v_now timestamptz;
    v_previous cp_product_media.replacements%ROWTYPE;
BEGIN
    IF v_actor IS NULL
       OR auth.jwt()->>'role'
          IS DISTINCT FROM 'authenticated'
       OR public.cp_catalog_vendor_access(v_actor)
          IS DISTINCT FROM true
       OR p_product_id IS NULL
       OR p_old_image_id IS NULL
       OR p_upload_id IS NULL
    THEN
        RAISE EXCEPTION 'Authorized vendor required'
            USING ERRCODE = '42501';
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended(
            'cp_product_media:' || v_actor::text,0
        )
    );

    PERFORM 1
    FROM public.products
    WHERE id = p_product_id
      AND vendor_id = v_actor
      AND currency = 'PKR'
      AND is_approved IS FALSE
    FOR NO KEY UPDATE;

    IF NOT FOUND
       OR public.cp_catalog_vendor_access(v_actor)
          IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Editable product required'
            USING ERRCODE = '42501';
    END IF;

    v_now := clock_timestamp();

    v_path := v_actor::text || '/' ||
              p_product_id::text || '/' ||
              p_upload_id::text || '.webp';

    SELECT * INTO v_previous
    FROM cp_product_media.replacements
    WHERE storage_path = v_path;

    IF FOUND THEN
        IF v_previous.product_id
               IS DISTINCT FROM p_product_id
           OR v_previous.vendor_id
               IS DISTINCT FROM v_actor
           OR v_previous.old_image_id
               IS DISTINCT FROM p_old_image_id
        THEN
            RAISE EXCEPTION 'Replacement request mismatch';
        END IF;

        IF v_previous.completed_at IS NOT NULL THEN
            RETURN v_path;
        END IF;

        IF EXISTS (
            SELECT 1
            FROM cp_product_media.reservations
            WHERE path = v_path
              AND expires_at > v_now
        ) THEN
            RETURN v_path;
        END IF;

        RAISE EXCEPTION 'Replacement reservation expired';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.product_images
        WHERE id = p_old_image_id
          AND product_id = p_product_id
          AND storage_bucket = 'product-image-drafts'
          AND public.cp_draft_image_path_allowed(
              storage_path
          ) IS TRUE
    )
    THEN
        RAISE EXCEPTION 'Editable image not found';
    END IF;

    IF public.cp_product_image_retired(v_path)
       OR EXISTS (
           SELECT 1
           FROM cp_product_media.reservations
           WHERE path = v_path
       )
       OR EXISTS (
           SELECT 1
           FROM public.product_images
           WHERE storage_path = v_path
       )
       OR EXISTS (
           SELECT 1
           FROM storage.objects
           WHERE bucket_id = 'product-image-drafts'
             AND name = v_path
       )
    THEN
        RAISE EXCEPTION 'Replacement path already used';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM cp_product_media.replacements x
        JOIN cp_product_media.reservations r
            ON r.path = x.storage_path
        WHERE x.product_id = p_product_id
          AND x.completed_at IS NULL
          AND r.expires_at > v_now
    )
    THEN
        RAISE EXCEPTION 'Another replacement is pending';
    END IF;

    -- Shared upload quotas.

    IF (
        SELECT count(*)
        FROM cp_product_media.reservations
        WHERE vendor_id = v_actor
          AND reserved_at > v_now - interval '1 hour'
    ) >= 30 OR (
        SELECT count(*)
        FROM cp_product_media.reservations
        WHERE vendor_id = v_actor
          AND reserved_at > v_now - interval '1 day'
    ) >= 150
    THEN
        RAISE EXCEPTION 'Upload quota exceeded';
    END IF;

    INSERT INTO cp_product_media.reservations (
        path,vendor_id,product_id,
        reserved_at,expires_at
    )
    VALUES (
        v_path,v_actor,p_product_id,
        v_now,v_now + interval '1 hour'
    );

    INSERT INTO cp_product_media.replacements (
        storage_path,product_id,vendor_id,old_image_id
    )
    VALUES (
        v_path,p_product_id,v_actor,p_old_image_id
    );

    RETURN v_path;
END;
$function$;


-- Prevent replacement reservations being registered
-- as ordinary additional images.

CREATE FUNCTION public.cp_guard_replacement_attachment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
BEGIN
    IF NEW.storage_bucket = 'product-image-drafts'
       AND EXISTS (
           SELECT 1
           FROM cp_product_media.replacements r
           WHERE r.storage_path = NEW.storage_path
             AND (
                 r.new_image_id IS DISTINCT FROM NEW.id
                 OR r.product_id
                    IS DISTINCT FROM NEW.product_id
             )
       )
    THEN
        RAISE EXCEPTION 'Atomic replacement required';
    END IF;

    RETURN NEW;
END;
$function$;

CREATE TRIGGER cp_guard_replacement_attachment
BEFORE INSERT OR UPDATE OF
    id,product_id,storage_bucket,storage_path
ON public.product_images
FOR EACH ROW
EXECUTE FUNCTION
    public.cp_guard_replacement_attachment();


-- Finalize only after trusted upload validation.

CREATE FUNCTION public.cp_complete_image_replacement(
    p_product_id uuid,
    p_old_image_id uuid,
    p_upload_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_path text;
    v_request cp_product_media.replacements%ROWTYPE;
    v_old public.product_images%ROWTYPE;
    v_new public.product_images%ROWTYPE;
    v_new_id uuid;
BEGIN
    IF v_actor IS NULL
       OR auth.jwt()->>'role'
          IS DISTINCT FROM 'authenticated'
       OR public.cp_catalog_vendor_access(v_actor)
          IS DISTINCT FROM true
       OR p_product_id IS NULL
       OR p_old_image_id IS NULL
       OR p_upload_id IS NULL
    THEN
        RAISE EXCEPTION 'Authorized vendor required'
            USING ERRCODE = '42501';
    END IF;

    PERFORM 1
    FROM public.products
    WHERE id = p_product_id
      AND vendor_id = v_actor
      AND currency = 'PKR'
      AND is_approved IS FALSE
    FOR NO KEY UPDATE;

    IF NOT FOUND
       OR public.cp_catalog_vendor_access(v_actor)
          IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Editable product required'
            USING ERRCODE = '42501';
    END IF;

    v_path := v_actor::text || '/' ||
              p_product_id::text || '/' ||
              p_upload_id::text || '.webp';

    SELECT * INTO v_request
    FROM cp_product_media.replacements
    WHERE storage_path = v_path
      AND product_id = p_product_id
      AND vendor_id = v_actor
      AND old_image_id = p_old_image_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Replacement request not found';
    END IF;

    -- Idempotent completion retry.

    IF v_request.completed_at IS NOT NULL THEN

        SELECT * INTO v_new
        FROM public.product_images
        WHERE id = v_request.new_image_id
          AND product_id = p_product_id
          AND storage_bucket = 'product-image-drafts'
          AND storage_path = v_path;

        IF NOT FOUND
           OR public.cp_trusted_product_image(v_path)
              IS DISTINCT FROM true
        THEN
            RAISE EXCEPTION
                'Previously replaced image no longer available';
        END IF;

        RETURN jsonb_build_object(
            'product_id',p_product_id,
            'old_image_id',p_old_image_id,
            'image_id',v_new.id,
            'storage_path',v_path,
            'is_main',v_new.is_main,
            'sort_order',v_new.sort_order,
            'replayed',true
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM cp_product_media.reservations
        WHERE path = v_path
          AND vendor_id = v_actor
          AND product_id = p_product_id
          AND expires_at > clock_timestamp()
    )
    THEN
        RAISE EXCEPTION 'Replacement reservation expired';
    END IF;

    IF public.cp_product_image_retired(v_path)
       OR public.cp_draft_image_object_exists(v_path)
          IS DISTINCT FROM true
       OR public.cp_trusted_product_image(v_path)
          IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Validated replacement required';
    END IF;

    SELECT * INTO v_old
    FROM public.product_images
    WHERE id = p_old_image_id
      AND product_id = p_product_id
      AND storage_bucket = 'product-image-drafts';

    IF NOT FOUND
       OR public.cp_draft_image_path_allowed(
           v_old.storage_path
       ) IS DISTINCT FROM true
    THEN
        RAISE EXCEPTION 'Editable image not found';
    END IF;

    v_new_id := gen_random_uuid();

    UPDATE cp_product_media.replacements
    SET new_image_id = v_new_id,
        completed_at = clock_timestamp()
    WHERE storage_path = v_path
      AND completed_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Replacement state changed';
    END IF;

    -- Migration 13 records the old image retirement.

    DELETE FROM public.product_images
    WHERE id = p_old_image_id
      AND product_id = p_product_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Old image removal not confirmed';
    END IF;

    INSERT INTO public.product_images (
        id,
        product_id,
        image_url,
        storage_bucket,
        storage_path,
        alt_text,
        sort_order,
        is_main
    )
    VALUES (
        v_new_id,
        p_product_id,
        'storage://product-image-drafts/' || v_path,
        'product-image-drafts',
        v_path,
        v_old.alt_text,
        v_old.sort_order,
        v_old.is_main
    );

    RETURN jsonb_build_object(
        'product_id',p_product_id,
        'old_image_id',p_old_image_id,
        'image_id',v_new_id,
        'storage_path',v_path,
        'is_main',v_old.is_main,
        'sort_order',v_old.sort_order,
        'replayed',false
    );
END;
$function$;


REVOKE ALL ON FUNCTION
    public.cp_reserve_image_replacement(uuid,uuid,uuid),
    public.cp_complete_image_replacement(uuid,uuid,uuid),
    public.cp_guard_replacement_attachment()
FROM PUBLIC,anon,authenticated,service_role,
     authenticator,cp_product_media_writer;

GRANT EXECUTE ON FUNCTION
    public.cp_reserve_image_replacement(uuid,uuid,uuid),
    public.cp_complete_image_replacement(uuid,uuid,uuid)
TO authenticated;

COMMIT;
