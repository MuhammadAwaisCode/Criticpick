BEGIN;

DROP FUNCTION IF EXISTS
    public.cp_public_official_storefront_v2();

DROP FUNCTION IF EXISTS
    public.cp_public_vendor_store_v2(text, uuid);

DROP FUNCTION IF EXISTS
    public.cp_public_catalogue_page_v2(text, uuid, text);

DROP FUNCTION IF EXISTS
    public.cp_catalogue_representatives_v2(
        text, uuid, uuid, integer, text
    );

COMMIT;
