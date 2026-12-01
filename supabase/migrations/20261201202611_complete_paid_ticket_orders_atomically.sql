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
BEGIN
  SELECT *
  INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable.' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.payment_status = 'completed' THEN
    RETURN false;
  END IF;

  UPDATE public.orders
  SET payment_status = 'completed',
      payment_ref = p_provider_tx_id,
      paid_at = NOW()
  WHERE id = p_order_id;

  UPDATE public.tickets
  SET status = 'valid'
  WHERE order_id = p_order_id
    AND status = 'cancelled';

  IF v_order.event_id IS NOT NULL THEN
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
  END IF;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.complete_lumareel_ticket_order(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_lumareel_ticket_order(text, text) TO service_role;
