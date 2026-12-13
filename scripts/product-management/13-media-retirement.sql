BEGIN;

SET LOCAL search_path = pg_catalog,pg_temp;
SET LOCAL lock_timeout = '5s';

-- Permanent retirement records and cleanup queue.

CREATE TABLE cp_product_media.retired_images (
    storage_path text PRIMARY KEY,

    product_id uuid NOT NULL,

    image_id uuid NOT NULL UNIQUE,

    retired_at timestamptz NOT NULL DEFAULT now(),

    cleanup_after timestamptz NOT NULL
        DEFAULT (now() + interval '1 hour'),

    cleaned_at timestamptz,

    CHECK (
        storage_path COLLATE "C" ~
        '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/){2}[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$'
    ),

    CHECK (
        split_part(storage_path,'/',2)
        = product_id::text
    )
);

ALTER TABLE cp_product_media.retired_images
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON cp_product_media.retired_images
FROM PUBLIC,anon,authenticated,service_role,
     authenticator,cp_product_media_writer;

CREATE INDEX cp_retired_images_cleanup_idx
ON cp_product_media.retired_images(cleanup_after)
WHERE cleaned_at IS NULL;


-- Prevent shared references to the same private object.

CREATE UNIQUE INDEX cp_private_image_path_unique
ON public.product_images(storage_path)
WHERE storage_bucket = 'product-image-drafts';


-- Check whether a path has been permanently retired.

CREATE FUNCTION public.cp_product_image_retired(
    p_path text
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM cp_product_media.retired_images
        WHERE storage_path = p_path
    );
$function$;

REVOKE ALL ON FUNCTION
    public.cp_product_image_retired(text)
FROM PUBLIC,anon,authenticated,service_role,
     authenticator,cp_product_media_writer;

GRANT EXECUTE ON FUNCTION
    public.cp_product_image_retired(text)
TO authenticated,cp_product_media_writer;


-- Every removed private image enters the cleanup queue.

CREATE FUNCTION public.cp_retire_deleted_product_image()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
BEGIN
    IF OLD.storage_bucket = 'product-image-drafts'
    THEN
        PERFORM pg_advisory_xact_lock(
            hashtextextended(
                'cp_retired_image:' || OLD.storage_path,
                0
            )
        );

        INSERT INTO cp_product_media.retired_images (
            storage_path,
            product_id,
            image_id,
            retired_at,
            cleanup_after
        )
        VALUES (
            OLD.storage_path,
            OLD.product_id,
            OLD.id,
            clock_timestamp(),
            clock_timestamp() + interval '1 hour'
        );

    END IF;

    RETURN OLD;
END;
$function$;

CREATE TRIGGER cp_retire_product_image
AFTER DELETE ON public.product_images
FOR EACH ROW
EXECUTE FUNCTION
    public.cp_retire_deleted_product_image();


-- Prevent retired paths and image IDs from being reused.

CREATE FUNCTION public.cp_guard_product_image_attachment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','pg_temp'
AS $function$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.storage_bucket = 'product-image-drafts'
           AND (
               NEW.storage_bucket
                   IS DISTINCT FROM OLD.storage_bucket
               OR NEW.storage_path
                   IS DISTINCT FROM OLD.storage_path
               OR NEW.product_id
                   IS DISTINCT FROM OLD.product_id
               OR NEW.id
                   IS DISTINCT FROM OLD.id
           )
        THEN
            RAISE EXCEPTION
                'Private image identity cannot be changed';
        END IF;
    END IF;

    IF NEW.storage_bucket = 'product-image-drafts'
    THEN
        PERFORM pg_advisory_xact_lock(
            hashtextextended(
                'cp_retired_image:' || NEW.storage_path,
                0
            )
        );

        IF EXISTS (
            SELECT 1
            FROM cp_product_media.retired_images
            WHERE storage_path = NEW.storage_path
               OR image_id = NEW.id
        )
        THEN
            RAISE EXCEPTION
                'Retired image cannot be registered';
        END IF;
    END IF;

    RETURN NEW;
END;
$function$;

CREATE TRIGGER cp_guard_product_image_attachment
BEFORE INSERT OR UPDATE OF
    id,product_id,storage_bucket,storage_path
ON public.product_images
FOR EACH ROW
EXECUTE FUNCTION
    public.cp_guard_product_image_attachment();


-- Prevent reads and writes of retired Storage paths.
-- Existing bucket policies remain in effect.

CREATE POLICY cp_retired_product_image_fence
ON storage.objects
AS RESTRICTIVE
FOR ALL
TO authenticated,cp_product_media_writer
USING (
    bucket_id IS DISTINCT FROM 'product-image-drafts'
    OR public.cp_product_image_retired(name) IS FALSE
)
WITH CHECK (
    bucket_id IS DISTINCT FROM 'product-image-drafts'
    OR public.cp_product_image_retired(name) IS FALSE
);


REVOKE ALL ON FUNCTION
    public.cp_retire_deleted_product_image(),
    public.cp_guard_product_image_attachment()
FROM PUBLIC,anon,authenticated,service_role,
     authenticator,cp_product_media_writer;

COMMIT;
