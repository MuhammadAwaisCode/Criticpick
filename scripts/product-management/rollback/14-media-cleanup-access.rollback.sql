BEGIN;

SET LOCAL search_path = pg_catalog,pg_temp;

REVOKE DELETE ON storage.objects
FROM cp_product_media_writer;

DROP POLICY cp_product_media_cleanup_delete
ON storage.objects;

DROP POLICY cp_product_media_cleanup_read
ON storage.objects;

DROP POLICY cp_product_media_writer_delete_fence
ON storage.objects;

CREATE POLICY cp_product_media_writer_no_delete
ON storage.objects
AS RESTRICTIVE
FOR DELETE TO cp_product_media_writer
USING (false);

ALTER POLICY cp_product_media_writer_fence
ON storage.objects
USING (
    bucket_id = 'product-image-drafts'
    AND public.cp_media_writer_path_allowed(name)
)
WITH CHECK (
    bucket_id = 'product-image-drafts'
    AND public.cp_media_writer_path_allowed(name)
);

ALTER POLICY cp_retired_product_image_fence
ON storage.objects
TO authenticated,cp_product_media_writer;

DROP FUNCTION public.cp_media_cleanup_confirm(text);

DROP FUNCTION public.cp_media_cleanup_batch();

DROP FUNCTION public.cp_media_cleanup_allowed(text);

DROP FUNCTION cp_product_media.cleanup_actor();

COMMIT;
