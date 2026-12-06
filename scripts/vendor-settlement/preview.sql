-- psql only. Run against an isolated non-production clone. No fixture transactions.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
\ir proposal.sql
\ir verify.sql
ROLLBACK;
DO $rollback$
BEGIN
  IF to_regclass('public.finance_item_allocations') IS NOT NULL
    OR to_regprocedure('public.cp_guard_item_allocation()') IS NOT NULL
    OR to_regprocedure('public.cp_post_vendor_settlement(uuid)') IS NOT NULL
  THEN RAISE EXCEPTION 'Proposal objects persisted after preview'; END IF;
END $rollback$;
