BEGIN;

DROP FUNCTION public.cp_reorder_draft_images(
    uuid,uuid[],uuid[]
);

COMMIT;
