-- Read-only metadata collection. Review definitions locally and redact embedded secrets before sharing.
BEGIN READ ONLY;
WITH relevant AS (
 SELECT c.oid,n.nspname,c.relname,c.relrowsecurity,c.relacl
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE c.relkind IN ('r','p','v') AND n.nspname NOT IN ('information_schema','pg_catalog','auth')
 AND c.relname ~* '(tax|vat|kyc|document|listing|product|inventor|stock|domain|storefront|fulfill|shipping|carrier|courier|payment|checkout|settlement|market|bucket)'
)
SELECT nspname,relname,relrowsecurity,relacl,
 (SELECT jsonb_agg(jsonb_build_array(attname,format_type(atttypid,atttypmod)) ORDER BY attnum)
 FROM pg_attribute WHERE attrelid=r.oid AND attnum>0 AND NOT attisdropped) AS columns,
 (SELECT jsonb_agg(pg_get_constraintdef(oid)) FROM pg_constraint WHERE conrelid=r.oid) AS constraints,
 (SELECT jsonb_agg(to_jsonb(p)) FROM pg_policies p WHERE p.schemaname=r.nspname AND p.tablename=r.relname) AS policies
FROM relevant r ORDER BY nspname,relname;
SELECT p.oid::regprocedure AS signature,pg_get_userbyid(p.proowner) AS owner,p.proacl,p.proconfig,
 pg_get_functiondef(p.oid) AS definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname NOT IN ('pg_catalog','information_schema','auth','extensions') AND p.prokind='f'
AND p.proname ~* '(tax|vat|kyc|document|listing|catalog|product|domain|storefront|fulfill|shipping|carrier|courier|payment|checkout|settlement)';
ROLLBACK;
