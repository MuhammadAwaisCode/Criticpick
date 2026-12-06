-- Review-only proposal. A single PostgreSQL statement makes all DDL atomic.
-- No existing RPC, table, release constraint or ACL is replaced.
DO $migration$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_constraint
    WHERE conrelid='public.vendor_finance_release'::regclass AND conname='cp_finance_locked'
      AND convalidated AND pg_catalog.pg_get_expr(conbin,conrelid)='(NOT enabled)')
    OR (SELECT enabled FROM public.vendor_finance_release WHERE singleton) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Expected locked finance installation';
  END IF;

  CREATE TABLE public.finance_item_allocations (
    evidence_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    order_id uuid NOT NULL,
    vendor_id uuid NOT NULL,
    currency text NOT NULL CHECK (currency='PKR'),
    amount numeric NOT NULL CHECK (amount BETWEEN 0.01 AND 9999999999999999.99 AND amount=round(amount,2)),
    policy_version text NOT NULL CHECK (btrim(policy_version) <> ''),
    allocation_rule_version text NOT NULL CHECK (btrim(allocation_rule_version) <> ''),
    PRIMARY KEY (evidence_id,order_item_id),
    FOREIGN KEY (evidence_id,order_id,currency) REFERENCES public.finance_payment_evidence(id,order_id,currency),
    FOREIGN KEY (order_item_id,order_id,vendor_id) REFERENCES public.order_items(id,order_id,vendor_id),
    FOREIGN KEY (order_item_id,currency) REFERENCES public.order_items(id,currency)
  );
  CREATE INDEX finance_item_allocations_item ON public.finance_item_allocations(order_item_id);
  ALTER TABLE public.finance_item_allocations ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.finance_item_allocations FORCE ROW LEVEL SECURITY;
  REVOKE ALL ON public.finance_item_allocations FROM PUBLIC,anon,authenticated,service_role;

  CREATE FUNCTION public.cp_guard_item_allocation() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $guard$
  BEGIN
    RAISE EXCEPTION 'Item allocations locked' USING ERRCODE='55000';
  END $guard$;
  REVOKE ALL ON FUNCTION public.cp_guard_item_allocation() FROM PUBLIC,anon,authenticated,service_role;
  CREATE TRIGGER cp_guard_item_allocation BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.finance_item_allocations
    FOR EACH STATEMENT EXECUTE FUNCTION public.cp_guard_item_allocation();

  ALTER TABLE public.finance_item_allocations ENABLE ALWAYS TRIGGER cp_guard_item_allocation;

  -- Internal entry point accepts only an item identity. No amount or eligibility input.
  CREATE FUNCTION public.cp_post_vendor_settlement(p_item uuid) RETURNS void
  LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $posting$
  BEGIN
    IF (SELECT enabled FROM public.vendor_finance_release WHERE singleton FOR SHARE) IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Vendor finance locked' USING ERRCODE='55000';
    END IF;
    IF (SELECT enabled FROM public.vendor_activation_release WHERE singleton FOR SHARE) IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Vendor activation locked' USING ERRCODE='55000';
    END IF;
    RAISE EXCEPTION 'Posting locked pending policy, reversal and available-balance contracts'
      USING ERRCODE='55000';
  END $posting$;
  REVOKE ALL ON FUNCTION public.cp_post_vendor_settlement(uuid) FROM PUBLIC,anon,authenticated,service_role;
END $migration$;
