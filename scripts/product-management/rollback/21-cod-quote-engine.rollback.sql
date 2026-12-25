BEGIN;

DROP FUNCTION public.cp_checkout_build_quote_candidate_v1(
    uuid,uuid,uuid,jsonb
);

COMMIT;
