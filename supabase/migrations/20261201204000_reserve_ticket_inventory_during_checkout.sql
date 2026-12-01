-- Reserve category inventory atomically while a customer completes payment.
CREATE TABLE IF NOT EXISTS public.ticket_inventory_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  order_id text NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  category_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  status text NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'consumed', 'released')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  UNIQUE (order_id, category_id)
);

CREATE INDEX IF NOT EXISTS ticket_inventory_reservations_active_idx
  ON public.ticket_inventory_reservations (event_id, category_id, expires_at)
  WHERE status = 'reserved';

ALTER TABLE public.ticket_inventory_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ticket_inventory_reservations FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ticket_inventory_reservations TO service_role;

CREATE OR REPLACE FUNCTION public.reserve_lumareel_ticket_inventory(
  p_event_id text,
  p_order_id text,
  p_quantities jsonb,
  p_hold_minutes integer DEFAULT 30
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_event public.events%ROWTYPE;
  v_item jsonb;
  v_category jsonb;
  v_category_id text;
  v_quantity integer;
  v_quota integer;
  v_sold integer;
  v_reserved integer;
  v_expires_at timestamptz := now() + make_interval(mins => LEAST(120, GREATEST(5, COALESCE(p_hold_minutes, 30))));
  v_existing_count integer;
  v_reservation public.ticket_inventory_reservations%ROWTYPE;
BEGIN
  IF p_event_id IS NULL OR p_order_id IS NULL OR p_quantities IS NULL
     OR jsonb_typeof(p_quantities) <> 'array' OR jsonb_array_length(p_quantities) = 0 THEN
    RAISE EXCEPTION 'Invalid ticket inventory reservation request.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_event
  FROM public.events
  WHERE id = p_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(*) INTO v_existing_count
  FROM public.ticket_inventory_reservations
  WHERE order_id = p_order_id;

  IF v_existing_count > jsonb_array_length(p_quantities) THEN
    RAISE EXCEPTION 'Order already has a different inventory reservation.' USING ERRCODE = '23505';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_quantities)
  LOOP
    v_category_id := NULLIF(v_item->>'category_id', '');
    v_quantity := CASE WHEN (v_item->>'quantity') ~ '^[0-9]+$' THEN (v_item->>'quantity')::integer ELSE 0 END;

    IF v_category_id IS NULL OR v_quantity < 1 OR v_quantity > 100 THEN
      RAISE EXCEPTION 'Invalid category or ticket quantity.' USING ERRCODE = '22023';
    END IF;

    SELECT value INTO v_category
    FROM jsonb_array_elements(COALESCE(v_event.categories, '[]'::jsonb))
    WHERE value->>'id' = v_category_id
    LIMIT 1;

    IF v_category IS NULL THEN
      RAISE EXCEPTION 'Ticket category not found for this event.' USING ERRCODE = 'P0002';
    END IF;

    v_quota := COALESCE(NULLIF(v_category->>'quota', '')::integer, 0);
    v_sold := COALESCE(NULLIF(v_category->>'sold', '')::integer, 0);

    SELECT COALESCE(sum(quantity), 0)::integer INTO v_reserved
    FROM public.ticket_inventory_reservations
    WHERE event_id = p_event_id
      AND category_id = v_category_id
      AND status = 'reserved'
      AND expires_at > now()
      AND order_id <> p_order_id;

    IF v_quota <= 0 OR v_sold + v_reserved + v_quantity > v_quota THEN
      RAISE EXCEPTION 'Not enough tickets remaining in category %.', COALESCE(v_category->>'name', v_category_id)
        USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_reservation
    FROM public.ticket_inventory_reservations
    WHERE order_id = p_order_id AND category_id = v_category_id
    FOR UPDATE;

    IF FOUND THEN
      IF v_reservation.status <> 'reserved' OR v_reservation.quantity <> v_quantity THEN
        RAISE EXCEPTION 'Order already has a different inventory reservation.' USING ERRCODE = '23505';
      END IF;
      UPDATE public.ticket_inventory_reservations
      SET expires_at = v_expires_at
      WHERE id = v_reservation.id;
    ELSE
      INSERT INTO public.ticket_inventory_reservations
        (event_id, order_id, category_id, quantity, status, expires_at)
      VALUES
        (p_event_id, p_order_id, v_category_id, v_quantity, 'reserved', v_expires_at);
    END IF;
  END LOOP;

  IF (SELECT count(*) FROM public.ticket_inventory_reservations WHERE order_id = p_order_id)
      <> jsonb_array_length(p_quantities) THEN
    RAISE EXCEPTION 'Order already has a different inventory reservation.' USING ERRCODE = '23505';
  END IF;

  RETURN v_expires_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.reserve_lumareel_ticket_inventory(text, text, jsonb, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_lumareel_ticket_inventory(text, text, jsonb, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.release_lumareel_ticket_inventory(p_order_id text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_released integer;
BEGIN
  UPDATE public.ticket_inventory_reservations
  SET status = 'released', released_at = now()
  WHERE order_id = p_order_id AND status = 'reserved';
  GET DIAGNOSTICS v_released = ROW_COUNT;
  RETURN v_released;
END;
$function$;

REVOKE ALL ON FUNCTION public.release_lumareel_ticket_inventory(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_lumareel_ticket_inventory(text) TO service_role;

CREATE OR REPLACE FUNCTION public.complete_lumareel_ticket_order(
  p_order_id text,
  p_provider_tx_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_event public.events%ROWTYPE;
  v_reservation public.ticket_inventory_reservations%ROWTYPE;
  v_quota integer;
  v_sold integer;
  v_other_reserved integer;
  v_category jsonb;
BEGIN
  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable.' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.payment_status = 'completed' THEN
    RETURN false;
  END IF;

  SELECT * INTO v_event
  FROM public.events
  WHERE id = v_order.event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Événement introuvable pour cette commande.' USING ERRCODE = 'P0002';
  END IF;

  -- If a reservation expired while the provider was processing payment, only
  -- fulfill it when the remaining inventory can still cover the paid order.
  FOR v_reservation IN
    SELECT * FROM public.ticket_inventory_reservations
    WHERE order_id = p_order_id AND status = 'reserved'
    FOR UPDATE
  LOOP
    SELECT value INTO v_category
    FROM jsonb_array_elements(COALESCE(v_event.categories, '[]'::jsonb))
    WHERE value->>'id' = v_reservation.category_id
    LIMIT 1;

    IF v_category IS NULL THEN
      RAISE EXCEPTION 'La catégorie du billet n’existe plus.' USING ERRCODE = 'P0001';
    END IF;

    v_quota := COALESCE(NULLIF(v_category->>'quota', '')::integer, 0);
    v_sold := COALESCE(NULLIF(v_category->>'sold', '')::integer, 0);

    SELECT COALESCE(sum(quantity), 0)::integer INTO v_other_reserved
    FROM public.ticket_inventory_reservations
    WHERE event_id = v_order.event_id
      AND category_id = v_reservation.category_id
      AND status = 'reserved'
      AND expires_at > now()
      AND order_id <> p_order_id;

    IF v_quota <= 0 OR v_sold + v_other_reserved + v_reservation.quantity > v_quota THEN
      RAISE EXCEPTION 'Paiement reçu mais quota épuisé : réconciliation manuelle requise pour la commande %.', p_order_id
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  UPDATE public.orders
  SET payment_status = 'completed',
      payment_ref = p_provider_tx_id,
      paid_at = NOW()
  WHERE id = p_order_id;

  UPDATE public.tickets
  SET status = 'valid'
  WHERE order_id = p_order_id
    AND status = 'cancelled';

  UPDATE public.ticket_inventory_reservations
  SET status = 'consumed'
  WHERE order_id = p_order_id
    AND status = 'reserved';

  UPDATE public.events AS e
  SET categories = (
    SELECT COALESCE(
      jsonb_agg(
        CASE
          WHEN sales.category_id IS NOT NULL THEN
            jsonb_set(
              category.value,
              '{sold}',
              to_jsonb(COALESCE(NULLIF(category.value->>'sold', '')::integer, 0) + sales.quantity),
              true
            )
          ELSE category.value
        END
        ORDER BY category.ordinality
      ),
      '[]'::jsonb
    )
    FROM jsonb_array_elements(COALESCE(e.categories, '[]'::jsonb))
      WITH ORDINALITY AS category(value, ordinality)
    LEFT JOIN (
      SELECT category_id, COUNT(*)::integer AS quantity
      FROM public.tickets
      WHERE order_id = p_order_id
      GROUP BY category_id
    ) AS sales
      ON sales.category_id = category.value->>'id'
  )
  WHERE e.id = v_order.event_id;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.complete_lumareel_ticket_order(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_lumareel_ticket_order(text, text) TO service_role;
