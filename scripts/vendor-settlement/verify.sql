-- Run as the inspecting owner in the isolated installation. No data is returned.
DO $verify$
DECLARE
  role_name text;
  probe text;
  rel regclass:='public.finance_item_allocations'::regclass;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_class WHERE oid=rel AND relrowsecurity AND relforcerowsecurity)
    OR EXISTS (SELECT FROM pg_catalog.pg_policy WHERE polrelid=rel)
    OR NOT EXISTS (SELECT FROM pg_catalog.pg_trigger WHERE tgrelid=rel
        -- BEFORE STATEMENT for INSERT, DELETE, UPDATE and TRUNCATE, including replica mode.
        AND tgname='cp_guard_item_allocation' AND tgenabled='A' AND tgtype=62
        AND tgqual IS NULL AND NOT tgisinternal AND tgattr=''::int2vector
        AND tgfoid='public.cp_guard_item_allocation()'::regprocedure)
    OR (SELECT count(*) FROM pg_catalog.pg_constraint WHERE conrelid=rel AND convalidated AND contype='f')<>3
    OR NOT EXISTS (SELECT FROM pg_catalog.pg_constraint WHERE conrelid=rel AND contype='p'
      AND pg_catalog.pg_get_constraintdef(oid)='PRIMARY KEY (evidence_id, order_item_id)')
    OR EXISTS (SELECT FROM public.finance_item_allocations)
    OR (SELECT enabled FROM public.vendor_finance_release WHERE singleton) IS DISTINCT FROM false
    OR NOT EXISTS (SELECT FROM pg_catalog.pg_constraint WHERE conrelid='public.vendor_finance_release'::regclass
      AND conname='cp_finance_locked' AND convalidated AND pg_catalog.pg_get_expr(conbin,conrelid)='(NOT enabled)')
  THEN RAISE EXCEPTION 'Locked allocation installation differs from proposal'; END IF;
  -- Privilege predicates include PUBLIC and inherited grants. Also check roles
  -- each API identity can assume through SET ROLE (PostgreSQL 17 installation).
  FOR role_name IN
    SELECT r.rolname FROM pg_catalog.pg_roles r
    WHERE EXISTS (SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) api(name)
      WHERE pg_catalog.pg_has_role(api.name::name,r.oid,'SET'))
  LOOP
    IF has_table_privilege(role_name,rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      OR has_any_column_privilege(role_name,rel,'SELECT,INSERT,UPDATE,REFERENCES')
      OR has_function_privilege(role_name,'public.cp_guard_item_allocation()','EXECUTE')
      OR has_function_privilege(role_name,'public.cp_post_vendor_settlement(uuid)','EXECUTE')
    THEN RAISE EXCEPTION 'Unexpected effective privilege for %', role_name; END IF;
  END LOOP;
  -- No rows or financial values are supplied. Statement triggers must reject
  -- even empty writes by the inspecting owner. Unexpected success aborts verification.
  FOREACH probe IN ARRAY ARRAY[
    'INSERT INTO public.finance_item_allocations (amount) SELECT 1 WHERE false',
    'UPDATE public.finance_item_allocations SET amount=amount WHERE false',
    'DELETE FROM public.finance_item_allocations WHERE false',
    'TRUNCATE public.finance_item_allocations'
  ] LOOP
    BEGIN
      EXECUTE probe;
      RAISE EXCEPTION 'Allocation guard unexpectedly permitted %',split_part(probe,' ',1);
    EXCEPTION WHEN SQLSTATE '55000' THEN
      IF SQLERRM <> 'Item allocations locked' THEN RAISE; END IF;
    END;
  END LOOP;
  BEGIN
    PERFORM public.cp_post_vendor_settlement(NULL);
    RAISE EXCEPTION 'Posting unexpectedly returned';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    IF SQLERRM <> 'Vendor finance locked' THEN RAISE; END IF;
  END;
END $verify$;
