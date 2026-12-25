BEGIN;

CREATE SCHEMA criticpick_affiliate_tracking;

REVOKE ALL ON SCHEMA criticpick_affiliate_tracking
FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE criticpick_affiliate_tracking.visits (
    token_hash text PRIMARY KEY
        CHECK (token_hash ~ '^[a-f0-9]{64}$'),
    link_id uuid NOT NULL
        REFERENCES public.affiliate_links(id)
        ON DELETE CASCADE,
    actor_id uuid
        REFERENCES auth.users(id)
        ON DELETE CASCADE,
    link_created_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    superseded_at timestamptz,
    CHECK (created_at >= link_created_at),
    CHECK (created_at < expires_at),
    CHECK (
        expires_at =
        link_created_at + interval '8760 hours'
    )
);

ALTER TABLE criticpick_affiliate_tracking.visits
ENABLE ROW LEVEL SECURITY;

REVOKE ALL
ON TABLE criticpick_affiliate_tracking.visits
FROM PUBLIC, anon, authenticated, service_role;

CREATE INDEX cp_affiliate_visits_link_idx
ON criticpick_affiliate_tracking.visits(link_id);

CREATE INDEX cp_affiliate_visits_expiry_idx
ON criticpick_affiliate_tracking.visits(expires_at);

CREATE FUNCTION public.cp_record_affiliate_visit_v2(
    p_slug text,
    p_product_id uuid,
    p_previous_hash text,
    p_new_hash text,
    p_actor uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
    v_link public.affiliate_links%ROWTYPE;
    v_previous criticpick_affiliate_tracking.visits%ROWTYPE;
    v_now timestamptz;
BEGIN
    IF auth.jwt()->>'role'
       IS DISTINCT FROM 'service_role'
    THEN
        RAISE EXCEPTION 'Access denied'
            USING ERRCODE = '42501';
    END IF;

    IF p_slug IS NULL
       OR p_product_id IS NULL
       OR length(p_slug) <> 78
       OR p_new_hash IS NULL
       OR p_new_hash !~ '^[a-f0-9]{64}$'
       OR (
           p_previous_hash IS NOT NULL
           AND p_previous_hash !~ '^[a-f0-9]{64}$'
       )
       OR p_new_hash = p_previous_hash
    THEN
        RETURN NULL;
    END IF;

    SELECT *
    INTO v_link
    FROM public.affiliate_links
    WHERE slug = p_slug
      AND product_id = p_product_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF public.cp_resolve_affiliate_product(p_slug)
       IS DISTINCT FROM p_product_id
       OR v_link.created_at IS NULL
       OR v_link.clicks IS NULL
       OR v_link.clicks < 0
       OR v_link.clicks >= 2147483647
       OR NOT EXISTS (
           SELECT 1
           FROM auth.users u
           WHERE u.id = v_link.affiliate_id
             AND u.deleted_at IS NULL
             AND (
                 u.banned_until IS NULL
                 OR u.banned_until <= clock_timestamp()
             )
       )
    THEN
        RETURN NULL;
    END IF;

    IF p_actor IS NOT NULL AND (
        p_actor = v_link.affiliate_id
        OR NOT EXISTS (
            SELECT 1
            FROM auth.users u
            WHERE u.id = p_actor
              AND u.deleted_at IS NULL
              AND (
                  u.banned_until IS NULL
                  OR u.banned_until <= clock_timestamp()
              )
        )
    ) THEN
        RETURN NULL;
    END IF;

    IF p_previous_hash IS NOT NULL THEN
        SELECT *
        INTO v_previous
        FROM criticpick_affiliate_tracking.visits
        WHERE token_hash = p_previous_hash
        FOR UPDATE;
    END IF;

    v_now := clock_timestamp();

    IF v_link.created_at > v_now
       OR v_now >=
          v_link.created_at + interval '8760 hours'
    THEN
        RETURN NULL;
    END IF;

    IF v_previous.token_hash IS NOT NULL
       AND (
           v_previous.actor_id IS NULL
           OR v_previous.actor_id = p_actor
       )
    THEN
        IF v_previous.superseded_at IS NOT NULL THEN
            RETURN NULL;
        END IF;

        IF v_previous.link_id = v_link.id
           AND v_previous.expires_at > v_now
           AND v_previous.link_created_at =
               v_link.created_at
        THEN
            UPDATE criticpick_affiliate_tracking.visits
            SET actor_id = COALESCE(actor_id, p_actor)
            WHERE token_hash = p_previous_hash;

            UPDATE public.affiliate_links
            SET clicks = clicks + 1
            WHERE id = v_link.id;

            RETURN jsonb_build_object(
                'token', 'previous',
                'slug', v_link.slug,
                'product_id', v_link.product_id,
                'link_created_at', v_link.created_at,
                'expires_at', v_previous.expires_at
            );
        END IF;

        UPDATE criticpick_affiliate_tracking.visits
        SET superseded_at = v_now
        WHERE token_hash = p_previous_hash;
    END IF;

    INSERT INTO criticpick_affiliate_tracking.visits (
        token_hash,
        link_id,
        actor_id,
        link_created_at,
        created_at,
        expires_at
    )
    VALUES (
        p_new_hash,
        v_link.id,
        p_actor,
        v_link.created_at,
        v_now,
        v_link.created_at + interval '8760 hours'
    );

    UPDATE public.affiliate_links
    SET clicks = clicks + 1
    WHERE id = v_link.id;

    RETURN jsonb_build_object(
        'token', 'new',
        'slug', v_link.slug,
        'product_id', v_link.product_id,
        'link_created_at', v_link.created_at,
        'expires_at',
            v_link.created_at + interval '8760 hours'
    );
END;
$function$;

REVOKE ALL
ON FUNCTION public.cp_record_affiliate_visit_v2(
    text, uuid, text, text, uuid
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE
ON FUNCTION public.cp_record_affiliate_visit_v2(
    text, uuid, text, text, uuid
)
TO service_role;

COMMIT;
