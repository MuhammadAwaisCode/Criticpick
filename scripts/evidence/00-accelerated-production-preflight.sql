-- Read-only production metadata preflight. Does not run migrations.
SELECT jsonb_build_object(
 'canonical_product_owner_key', EXISTS (
   SELECT 1 FROM pg_catalog.pg_constraint c
   WHERE c.conrelid=to_regclass('public.products') AND c.contype IN ('u','p')
     AND c.convalidated AND NOT c.condeferrable
     AND c.conkey=ARRAY[(SELECT attnum FROM pg_catalog.pg_attribute WHERE attrelid=c.conrelid AND attname='id'),
                        (SELECT attnum FROM pg_catalog.pg_attribute WHERE attrelid=c.conrelid AND attname='vendor_id')]::smallint[]
 ),
 'market_foundation', to_regclass('cp_market.markets') IS NOT NULL AND to_regclass('cp_market.vendor_access') IS NOT NULL,
 'warehouse_preferences_installed', to_regclass('cp_warehouse.preferences') IS NOT NULL,
 'tax_drafts_installed', to_regclass('cp_market.tax_registration_drafts') IS NOT NULL,
 'tax_submissions_installed', to_regclass('cp_market.tax_submissions') IS NOT NULL,
 'regional_drafts_installed', to_regclass('cp_market.product_drafts') IS NOT NULL,
 'regional_reviews_installed', to_regclass('cp_market.listing_reviews') IS NOT NULL,
 'public_store_installed', to_regprocedure('public.cp_public_vendor_store_v1(text,uuid)') IS NOT NULL,
 'canonical_catalogue_rpc', EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure('public.cp_public_storefront(uuid,uuid)') AND p.prosecdef AND has_function_privilege('anon',p.oid,'EXECUTE')),
 'regional_draft_owner_fk', EXISTS(SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.conrelid=to_regclass('cp_market.product_drafts') AND c.confrelid=to_regclass('public.products') AND c.contype='f' AND c.convalidated AND pg_get_constraintdef(c.oid) LIKE 'FOREIGN KEY (product_id, vendor_id)%'),
 'tax_evidence_bucket', (SELECT jsonb_build_object('public',b.public,'file_size_limit',b.file_size_limit) FROM storage.buckets b WHERE b.id='vendor-tax-evidence'),
 'new_roles', coalesce((SELECT jsonb_agg(jsonb_build_object('role',r.rolname,'login',r.rolcanlogin,'superuser',r.rolsuper,'bypass_rls',r.rolbypassrls,'public_create',has_schema_privilege(r.oid,'public','CREATE')) ORDER BY r.rolname) FROM pg_catalog.pg_roles r WHERE r.rolname IN ('cp_warehouse_executor','cp_listing_reader','cp_tax_writer')),'[]'::jsonb)
) AS production_preflight;
