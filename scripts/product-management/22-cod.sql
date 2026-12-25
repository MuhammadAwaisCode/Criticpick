BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE SCHEMA cp_cod;
REVOKE ALL ON SCHEMA cp_cod FROM PUBLIC,anon,authenticated,service_role,authenticator;
CREATE TABLE cp_cod.quotes(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL, request_id uuid NOT NULL,
  address_id uuid NOT NULL, cart jsonb NOT NULL, snapshot jsonb NOT NULL,
  expires timestamptz NOT NULL, closed boolean NOT NULL DEFAULT false,
  order_id uuid UNIQUE REFERENCES public.orders(id) ON DELETE RESTRICT,
  referral_hint text, UNIQUE(customer_id,request_id)
);
ALTER TABLE cp_cod.quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cp_cod.quotes FROM PUBLIC,anon,authenticated,service_role,authenticator;

CREATE FUNCTION cp_cod.actor() RETURNS uuid LANGUAGE plpgsql
SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();
BEGIN
 IF auth.jwt()->>'role' IS DISTINCT FROM 'authenticated' OR
 current_setting('transaction_isolation') <> 'read committed' THEN
 RAISE EXCEPTION 'Customer required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.profiles p JOIN auth.users a ON a.id=p.id
 JOIN public.user_roles ur ON ur.user_id=p.id JOIN public.roles r ON r.id=ur.role_id
 WHERE p.id=u AND a.email_confirmed_at IS NOT NULL AND p.status='active'
 AND r.name='customer' FOR UPDATE OF p FOR SHARE OF ur,r;
 IF NOT FOUND THEN RAISE EXCEPTION 'Customer required' USING ERRCODE='42501'; END IF;
 RETURN u;
END $$;

CREATE FUNCTION cp_cod.calculate(u uuid,a uuid,cart jsonb,coupon text)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE rev uuid; addr jsonb; lines jsonb; totals jsonb; cid uuid;
 disc numeric:=0; eligible numeric; c public.coupons%ROWTYPE; n int;
BEGIN
 SELECT id INTO STRICT rev FROM public.cp_checkout_pricing_revisions
 WHERE enabled AND currency='PKR' FOR SHARE;
 IF NOT EXISTS(SELECT FROM public.currencies WHERE code='PKR' AND is_active FOR SHARE)
 OR NOT EXISTS(SELECT FROM public.cp_checkout_shipping_policies WHERE revision_id=rev FOR SHARE)
 THEN RAISE EXCEPTION 'Pricing unavailable'; END IF;
 SELECT jsonb_build_object('address_id',id,'name',name,'phone',phone,'street',street,
 'city',city,'state',state,'postal_code',postal,'country_code','PK','country',country_label)
 INTO addr FROM public.addresses WHERE id=a AND user_id=u
 AND lower(btrim(country_label)) IN ('pk','pakistan')
 AND btrim(name)<>'' AND btrim(phone)<>'' AND btrim(street)<>''
 AND length(btrim(city)) BETWEEN 1 AND 100 AND city !~ '[[:cntrl:]]' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invalid address'; END IF;
 IF jsonb_typeof(cart) IS DISTINCT FROM 'array' OR octet_length(cart::text)>32768
 THEN RAISE EXCEPTION 'Invalid cart'; END IF;
 n:=jsonb_array_length(cart);
 IF n NOT BETWEEN 1 AND 100 OR EXISTS(SELECT FROM jsonb_array_elements(cart) x
 WHERE jsonb_typeof(x) IS DISTINCT FROM 'object') THEN RAISE EXCEPTION 'Invalid cart'; END IF;
 IF EXISTS(SELECT FROM jsonb_array_elements(cart) x WHERE
 x - 'productId' - 'quantity' <> '{}'::jsonb OR
 jsonb_typeof(x->'productId') IS DISTINCT FROM 'string' OR
 x->>'productId' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR
 jsonb_typeof(x->'quantity') IS DISTINCT FROM 'number' OR x->>'quantity' !~ '^[1-9][0-9]?$')
 OR (SELECT count(DISTINCT x->>'productId') FROM jsonb_array_elements(cart)x)<>n
 THEN RAISE EXCEPTION 'Invalid cart'; END IF;

 SELECT jsonb_agg(to_jsonb(q) ORDER BY product_id) INTO lines FROM (
 SELECT p.id product_id,p.vendor_id,w.id warehouse_id,lower(btrim(w.city)) origin_city,
 (p.price*100)::bigint unit_price_minor,x.quantity,t.unit_weight_grams,t.tax_treatment,t.tax_rate_bps
 FROM jsonb_to_recordset(cart) x("productId" uuid,quantity integer)
 JOIN public.products p ON p.id=x."productId"
 JOIN public.inventory i ON i.product_id=p.id
 JOIN public.cp_checkout_product_terms t ON t.product_id=p.id AND t.vendor_id=p.vendor_id AND t.revision_id=rev
 JOIN public.vendor_warehouses w ON w.id=t.warehouse_id AND w.vendor_id=p.vendor_id
 JOIN cp_product_engine.details d ON d.product_id=p.id
 WHERE p.currency='PKR' AND p.is_approved AND p.price BETWEEN 0.01 AND 99999999.99
 AND p.price=round(p.price,2) AND public.cp_public_product_visible(p.id)
 AND i.stock-i.reserved_quantity>=x.quantity AND w.is_active AND w.country_code='PK'
 AND d.weight>0 AND t.unit_weight_grams=CASE d.weight_unit WHEN 'kg' THEN ceil(d.weight*1000) WHEN 'g' THEN ceil(d.weight) END
 AND NOT EXISTS(SELECT FROM cp_product_engine.variants v WHERE v.product_id=p.id)
 AND EXISTS(SELECT FROM public.warehouse_courier_mappings m JOIN public.courier_providers b
 ON b.id=m.courier_provider_id WHERE m.warehouse_id=w.id AND m.is_active
 AND m.registration_status='registered' AND m.registered_at<=now() AND btrim(m.pickup_address_code)<>''
 AND b.provider_code='POSTEX' AND b.country_code='PK' AND b.is_active AND b.supports_cod FOR SHARE OF m,b)
 ORDER BY p.id FOR SHARE OF p,t,w,d
 ) q;
 IF jsonb_array_length(lines) IS DISTINCT FROM n THEN RAISE EXCEPTION 'Unavailable checkout item'; END IF;
 totals:=public.cp_checkout_quote_totals_candidate(rev,lower(btrim(addr->>'city')),lines);
 IF totals->>'currency' IS DISTINCT FROM 'PKR' OR (totals->>'total_minor')::numeric IS NULL
 THEN RAISE EXCEPTION 'Invalid totals'; END IF;
 IF coupon IS NOT NULL THEN
  IF coupon !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$' OR lower(coupon)='welcome10'
  THEN RAISE EXCEPTION 'Coupon unavailable'; END IF;
  SELECT * INTO STRICT c FROM public.coupons WHERE lower(btrim(code))=lower(coupon)
   AND is_active AND is_public AND currency='PKR' AND starts_at<=clock_timestamp()
   AND (expires_at IS NULL OR expires_at>clock_timestamp())
   AND (usage_limit IS NULL OR usage<usage_limit) FOR UPDATE;
  SELECT sum((x->>'unit_price_minor')::numeric*(x->>'quantity')::int) INTO eligible
  FROM jsonb_array_elements(lines)x WHERE c.vendor_id IS NULL OR c.vendor_id=(x->>'vendor_id')::uuid;
  IF eligible IS NULL OR eligible<c.minimum_order_amount*100 THEN RAISE EXCEPTION 'Ineligible coupon'; END IF;
  disc:=CASE c.discount_type WHEN 'percentage' THEN round(eligible*c.discount_value/100)
    WHEN 'fixed' THEN least(eligible,round(c.discount_value*100)) END;
  IF disc IS NULL OR disc NOT BETWEEN 1 AND eligible THEN RAISE EXCEPTION 'Invalid discount'; END IF;
  cid:=c.id;
 END IF;
 RETURN (totals-'preview_only')||jsonb_build_object('address',addr,'revision',rev,'lines',lines,
 'coupon',coupon,'coupon_id',cid,'discount_minor',disc,'total_minor',(totals->>'total_minor')::numeric-disc);
END $$;

CREATE FUNCTION public.cp_customer_checkout_quote_v1(p_request_id uuid,p_address_id uuid,p_lines jsonb,p_coupon text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=cp_cod.actor(); q cp_cod.quotes; s jsonb;
BEGIN
 IF p_request_id IS NULL OR p_request_id::text !~ '-4...-[89ab]...-' THEN RAISE EXCEPTION 'Invalid request'; END IF;
 SELECT * INTO q FROM cp_cod.quotes WHERE customer_id=u AND request_id=p_request_id FOR UPDATE;
 IF FOUND THEN
  IF q.cart IS DISTINCT FROM p_lines OR q.address_id IS DISTINCT FROM p_address_id
   OR q.snapshot->>'coupon' IS DISTINCT FROM p_coupon OR q.closed OR q.expires<=clock_timestamp()
  THEN RAISE EXCEPTION 'New request required'; END IF;
 ELSE
  IF (SELECT count(*) FROM cp_cod.quotes WHERE customer_id=u AND expires>clock_timestamp() AND NOT closed)>=20
  THEN RAISE EXCEPTION 'Quote limit'; END IF;
  s:=cp_cod.calculate(u,p_address_id,p_lines,p_coupon);
  INSERT INTO cp_cod.quotes(customer_id,request_id,address_id,cart,snapshot,expires)
  VALUES(u,p_request_id,p_address_id,p_lines,s,clock_timestamp()+interval '10 minutes') RETURNING * INTO q;
 END IF;
 RETURN (q.snapshot-'address'-'coupon_id'-'revision'-'lines')||jsonb_build_object(
 'customer_id',u,'address_id',q.address_id,'request_id',q.request_id,'quote_id',q.id,
 'expires_at',q.expires,'payment_method','cod','lines',
 (SELECT jsonb_agg(jsonb_build_object('product_id',x->'product_id','vendor_id',x->'vendor_id',
 'quantity',x->'quantity','unit_price_minor',x->'unit_price_minor') ORDER BY x->>'product_id')
 FROM jsonb_array_elements(q.snapshot->'lines') x));
END $$;

CREATE FUNCTION public.cp_customer_checkout_place_v1(p_quote_id uuid,p_request_id uuid,p_expected_total_minor bigint,p_referral_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=cp_cod.actor(); q cp_cod.quotes; s jsonb; reply jsonb;
 oid_new uuid; l record; due numeric;
BEGIN
 SELECT * INTO STRICT q FROM cp_cod.quotes WHERE customer_id=u AND id=p_quote_id
 AND request_id=p_request_id FOR UPDATE;
 IF (q.snapshot->>'total_minor')::bigint IS DISTINCT FROM p_expected_total_minor
 OR p_expected_total_minor<=0 OR (p_referral_hash IS NOT NULL AND p_referral_hash !~ '^[a-f0-9]{64}$')
 THEN RAISE EXCEPTION 'Invalid confirmation'; END IF;
 reply:=jsonb_build_object('customer_id',u,'quote_id',q.id,'request_id',q.request_id,
 'currency','PKR','payment_method','cod','total_minor',p_expected_total_minor);
 IF NOT q.closed THEN
  BEGIN
   IF q.expires<=clock_timestamp() THEN RAISE EXCEPTION 'Expired'; END IF;
   s:=cp_cod.calculate(u,q.address_id,q.cart,q.snapshot->>'coupon');
   IF s IS DISTINCT FROM q.snapshot THEN RAISE EXCEPTION 'Quote changed'; END IF;
   FOR l IN SELECT * FROM jsonb_to_recordset(s->'lines') x(product_id uuid,quantity int) ORDER BY product_id LOOP
    UPDATE public.inventory SET reserved_quantity=reserved_quantity+l.quantity,updated_at=clock_timestamp()
     WHERE product_id=l.product_id AND stock-reserved_quantity>=l.quantity;
    IF NOT FOUND THEN RAISE EXCEPTION 'Stock changed'; END IF;
   END LOOP;
   IF s->>'coupon_id' IS NOT NULL THEN
    UPDATE public.coupons SET usage=usage+1 WHERE id=(s->>'coupon_id')::uuid
    AND (usage_limit IS NULL OR usage<usage_limit) AND (expires_at IS NULL OR expires_at>clock_timestamp());
    IF NOT FOUND THEN RAISE EXCEPTION 'Coupon unavailable'; END IF;
   END IF;
   IF q.expires<=clock_timestamp() THEN RAISE EXCEPTION 'Expired'; END IF;
   oid_new:=gen_random_uuid(); due:=p_expected_total_minor/100.0;
   INSERT INTO public.orders(id,user_id,customer_id,order_number,status,payment_status,payment_method,
    currency,subtotal,shipping_fee,tax_amount,discount_amount,amount,total,total_amount,
    shipping_address,coupon_id,checkout_request_id,checkout_request,placed_at)
   VALUES(oid_new,u,u::text,'CP-'||upper(replace(oid_new::text,'-','')),'pending','unpaid','cod','PKR',
    (s->>'subtotal_minor')::numeric/100,(s->>'shipping_minor')::numeric/100,
    (s->>'added_tax_minor')::numeric/100,(s->>'discount_minor')::numeric/100,due,due,due,
    s->'address',(s->>'coupon_id')::uuid,q.request_id,jsonb_build_object('quote_id',q.id,
    'address_id',q.address_id,'payment_method','cod','currency','PKR','expected_total',due),clock_timestamp());
   INSERT INTO public.order_items(order_id,product_id,vendor_id,product_name,quantity,price,currency,status,inventory_state,allocated_quantity)
   SELECT oid_new,p.id,p.vendor_id,p.title,x.quantity,x.unit_price_minor/100.0,'PKR','pending','reserved',0
   FROM jsonb_to_recordset(s->'lines') x(product_id uuid,quantity int,unit_price_minor bigint)
   JOIN public.products p ON p.id=x.product_id;
   IF (SELECT sum(total_price) FROM public.order_items WHERE order_id=oid_new)
    IS DISTINCT FROM (s->>'subtotal_minor')::numeric/100 THEN RAISE EXCEPTION 'Subtotal mismatch'; END IF;
   q.order_id:=oid_new;
  EXCEPTION WHEN raise_exception OR no_data_found THEN
   q.order_id:=NULL;
  END;
  UPDATE cp_cod.quotes SET closed=true,order_id=q.order_id,referral_hint=p_referral_hash WHERE id=q.id;
 END IF;
 IF q.order_id IS NULL THEN RETURN reply||jsonb_build_object('status','not_placed','terminal',true,
   'order_id',NULL,'payment_status',NULL); END IF;
 RETURN reply||jsonb_build_object('order_id',q.order_id,'status','placed','payment_status','unpaid');
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cp_cod FROM PUBLIC,anon,authenticated,service_role,authenticator;
REVOKE ALL ON FUNCTION public.cp_customer_checkout_quote_v1(uuid,uuid,jsonb,text),
 public.cp_customer_checkout_place_v1(uuid,uuid,bigint,text) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION public.cp_customer_checkout_quote_v1(uuid,uuid,jsonb,text),
 public.cp_customer_checkout_place_v1(uuid,uuid,bigint,text) TO authenticated;
COMMIT;
