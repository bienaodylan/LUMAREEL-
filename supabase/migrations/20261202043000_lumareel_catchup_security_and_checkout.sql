-- ============================================================================
-- LUMARÉEL — MIGRATION DE RATTRAPAGE COMPLÈTE (SÉCURITÉ, BILLETTERIE, SCANNER, E-MAILS)
-- Regroupe en un seul fichier 100 % idempotent toutes les migrations précédentes
-- susceptibles d'avoir été ignorées ou d'avoir échoué dans Supabase SQL Editor :
--   1. Révocation sécurisée des liens scanner (20261201202020)
--   2. Verrouillage des écritures directes client sur orders/tickets & organizers (20261201202802, 20261201202851)
--   3. Réservation atomique de stock au paiement + validation atomique de commande (20261201202611, 20261201204000)
--   4. Journaux de scans digitaux + durcissement verify_and_check_in_physical_ticket (20261129200000, 20261201205000)
--   5. Table inbound_emails pour E-mails & Réception (20261130010000)
--   6. Rechargement immédiat du cache schéma PostgREST
-- ============================================================================

-- 1. RÉVOCATION SÉCURISÉE DES LIENS VIGILES (scanner_tokens)
CREATE OR REPLACE FUNCTION public.revoke_lumareel_scanner_token(
  p_event_id text,
  p_token text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  v_role := public.lumareel_current_admin_role();
  IF v_role NOT IN ('super_admin', 'box_office') THEN
    RAISE EXCEPTION 'Insufficient role to revoke scanner tokens' USING ERRCODE = '42501';
  END IF;

  UPDATE public.scanner_tokens
  SET is_revoked = true
  WHERE event_id = p_event_id
    AND token = p_token
    AND is_revoked = false;

  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.revoke_lumareel_scanner_token(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_lumareel_scanner_token(text, text) TO authenticated, service_role;

-- 2. VERROUILLAGE DES ÉCRITURES DIRECTES CLIENT SUR ORDERS, TICKETS & EXTERNAL_ORGANIZERS
DO $$
BEGIN
  IF to_regclass('public.orders') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Public Insert Orders" ON public.orders;
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.orders FROM PUBLIC, anon, authenticated;
  END IF;

  IF to_regclass('public.tickets') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Public Insert Tickets" ON public.tickets;
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.tickets FROM PUBLIC, anon, authenticated;
  END IF;

  IF to_regclass('public.external_organizers') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Public Insert Organizers" ON public.external_organizers;
    REVOKE INSERT ON TABLE public.external_organizers FROM PUBLIC, anon;
    GRANT INSERT ON TABLE public.external_organizers TO authenticated;
  END IF;
END;
$$;

-- 3. RÉSERVATION ATOMIQUE DE STOCK AU PAIEMENT & COMPLETION ATOMIQUE DES COMMANDES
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

-- 4. JOURNAUX DE SCANS DIGITAUX & DURCISSEMENT verify_and_check_in_physical_ticket
CREATE TABLE IF NOT EXISTS public.digital_ticket_scan_logs (
  id BIGSERIAL PRIMARY KEY,
  ticket_id TEXT,
  ticket_serial TEXT,
  token_or_serial TEXT,
  event_id TEXT,
  agent_name TEXT,
  result TEXT NOT NULL,
  message TEXT,
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS digital_ticket_scan_logs_ticket_id_idx
  ON public.digital_ticket_scan_logs (ticket_id, scanned_at DESC);
CREATE INDEX IF NOT EXISTS digital_ticket_scan_logs_event_id_idx
  ON public.digital_ticket_scan_logs (event_id, scanned_at DESC);

ALTER TABLE public.digital_ticket_scan_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.digital_ticket_scan_logs FROM anon, authenticated;
GRANT ALL ON public.digital_ticket_scan_logs TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.digital_ticket_scan_logs_id_seq TO service_role;

DO $$
BEGIN
  IF to_regclass('public.print_tickets') IS NOT NULL AND to_regclass('public.print_batches') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.verify_and_check_in_physical_ticket(
        p_token text,
        p_event_id text,
        p_agent_name text,
        p_scanner_token text
      )
      RETURNS jsonb
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path TO 'public', 'pg_temp'
      AS $inner$
      DECLARE
        v_gate public.scanner_tokens%rowtype;
        v_ticket public.print_tickets%rowtype;
        v_digital public.tickets%rowtype;
        v_result text;
        v_message text;
        v_now timestamptz := now();
        v_agent text := left(coalesce(nullif(p_agent_name, ''), 'Agent de contrôle'), 100);
      BEGIN
        SELECT * INTO v_gate
        FROM public.scanner_tokens
        WHERE token = p_scanner_token
          AND is_revoked = false
          AND expires_at > v_now;

        IF NOT FOUND OR (p_event_id IS NOT NULL AND v_gate.event_id <> p_event_id) THEN
          RETURN jsonb_build_object('valid', false, 'status', 'INVALID', 'error', 'Lien vigile invalide ou expiré.');
        END IF;

        SELECT * INTO v_digital
        FROM public.tickets
        WHERE upper(token) = upper(p_token)
           OR upper(serial_number) = upper(p_token)
        FOR UPDATE;

        IF FOUND THEN
          IF v_digital.event_id <> v_gate.event_id OR (p_event_id IS NOT NULL AND v_digital.event_id <> p_event_id) THEN
            v_result := 'WRONG_EVENT';
            v_message := 'Ce billet est pour un autre concert.';
          ELSIF v_digital.status = 'used' THEN
            v_result := 'ALREADY_USED';
            v_message := 'BILLET DÉJÀ UTILISÉ. REFUS D’ACCÈS.';
          ELSIF v_digital.status = 'cancelled' THEN
            v_result := 'CANCELLED';
            v_message := 'Ce billet a été annulé ou transféré.';
          ELSIF v_digital.status <> 'valid' THEN
            v_result := 'INVALID';
            v_message := 'Statut de billet non reconnu.';
          ELSE
            UPDATE public.tickets
            SET status = 'used',
                checked_in_at = v_now,
                checked_in_by = v_agent
            WHERE id = v_digital.id;

            v_digital.status := 'used';
            v_digital.checked_in_at := v_now;
            v_digital.checked_in_by := v_agent;
            v_result := 'SUCCESS';
            v_message := 'ACCÈS AUTORISÉ';
          END IF;

          INSERT INTO public.digital_ticket_scan_logs (
            ticket_id, ticket_serial, token_or_serial, event_id, agent_name, result, message, scanned_at
          ) VALUES (
            v_digital.id, v_digital.serial_number, left(coalesce(p_token, ''), 160),
            v_gate.event_id, v_agent, v_result, v_message, v_now
          );

          RETURN jsonb_build_object(
            'valid', v_result = 'SUCCESS',
            'status', v_result,
            'message', v_message,
            'error', CASE WHEN v_result IN ('INVALID', 'WRONG_EVENT', 'CANCELLED') THEN v_message ELSE NULL END,
            'holderName', v_digital.holder_name,
            'categoryName', v_digital.category_name,
            'eventTitle', v_digital.event_title,
            'serialNumber', v_digital.serial_number,
            'scannedAt', CASE WHEN v_result IN ('SUCCESS', 'ALREADY_USED') THEN coalesce(v_digital.checked_in_at, v_now) ELSE NULL END,
            'ticket', jsonb_build_object(
              'id', v_digital.id,
              'holderName', v_digital.holder_name,
              'categoryName', v_digital.category_name,
              'eventTitle', v_digital.event_title,
              'eventVenue', v_digital.event_venue,
              'eventDate', v_digital.event_date,
              'eventTime', v_digital.event_time,
              'serialNumber', v_digital.serial_number,
              'status', v_digital.status,
              'scannedAt', v_digital.checked_in_at,
              'scannedBy', v_digital.checked_in_by
            )
          );
        END IF;

        SELECT * INTO v_ticket
        FROM public.print_tickets
        WHERE token = upper(p_token) OR serial_number = upper(p_token)
        FOR UPDATE;

        IF NOT FOUND THEN
          v_result := 'INVALID';
          v_message := 'Billet introuvable ou faux code QR.';
        ELSIF v_ticket.batch_ref IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.print_batches b
          WHERE b.ref = v_ticket.batch_ref AND b.event_id = v_gate.event_id
        ) THEN
          v_result := 'WRONG_EVENT';
          v_message := 'Ce billet est pour un autre concert.';
        ELSIF v_ticket.status = 'used' THEN
          v_result := 'ALREADY_USED';
          v_message := 'BILLET DÉJÀ UTILISÉ. REFUS D’ACCÈS.';
        ELSIF v_ticket.status = 'cancelled' THEN
          v_result := 'CANCELLED';
          v_message := 'Ce billet a été annulé.';
        ELSIF v_ticket.status <> 'valid' THEN
          v_result := 'INVALID';
          v_message := 'Statut de billet physique non reconnu.';
        ELSE
          UPDATE public.print_tickets
          SET status = 'used', checked_in_at = v_now, checked_in_by = v_agent
          WHERE id = v_ticket.id;
          v_ticket.status := 'used';
          v_ticket.checked_in_at := v_now;
          v_ticket.checked_in_by := v_agent;
          v_result := 'SUCCESS';
          v_message := 'ACCÈS AUTORISÉ';
        END IF;

        INSERT INTO public.physical_ticket_scan_logs (
          ticket_id, token_or_serial, event_id, agent_name, result, message, scanned_at, ticket_serial
        ) VALUES (
          v_ticket.id, left(coalesce(p_token, ''), 160), v_gate.event_id, v_agent,
          v_result, v_message, v_now, v_ticket.serial_number
        );

        RETURN jsonb_build_object(
          'valid', v_result = 'SUCCESS',
          'status', v_result,
          'message', v_message,
          'error', CASE WHEN v_result = 'INVALID' THEN v_message ELSE NULL END,
          'holderName', 'Billet physique',
          'categoryName', coalesce((SELECT category_name FROM public.print_batches WHERE ref = v_ticket.batch_ref), ''),
          'eventTitle', v_gate.event_title,
          'serialNumber', v_ticket.serial_number,
          'scannedAt', CASE WHEN v_result IN ('SUCCESS', 'ALREADY_USED') THEN coalesce(v_ticket.checked_in_at, v_now) ELSE NULL END,
          'ticket', jsonb_build_object(
            'id', v_ticket.id,
            'holderName', 'Billet physique',
            'categoryName', coalesce((SELECT category_name FROM public.print_batches WHERE ref = v_ticket.batch_ref), ''),
            'eventTitle', v_gate.event_title,
            'eventVenue', v_gate.venue,
            'eventDate', v_gate.event_date,
            'eventTime', v_gate.event_time,
            'serialNumber', v_ticket.serial_number,
            'status', v_ticket.status,
            'scannedAt', v_ticket.checked_in_at,
            'scannedBy', v_ticket.checked_in_by
          )
        );
      END;
      $inner$;
    $fn$;

    REVOKE ALL ON FUNCTION public.verify_and_check_in_physical_ticket(text, text, text, text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.verify_and_check_in_physical_ticket(text, text, text, text) TO anon, authenticated, service_role;
  END IF;
END;
$$;

-- 5. TABLE INBOUND_EMAILS (E-mails & Réception)
CREATE TABLE IF NOT EXISTS public.inbound_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resend_email_id text UNIQUE,
  from_email text NOT NULL,
  from_name text,
  to_emails text[] NOT NULL DEFAULT '{}'::text[],
  cc_emails text[] DEFAULT '{}'::text[],
  subject text,
  text_body text,
  html_body text,
  headers jsonb DEFAULT '{}'::jsonb,
  attachments jsonb DEFAULT '[]'::jsonb,
  is_read boolean NOT NULL DEFAULT false,
  is_archived boolean NOT NULL DEFAULT false,
  received_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inbound_emails_received_at ON public.inbound_emails (received_at DESC);
ALTER TABLE public.inbound_emails ENABLE ROW LEVEL SECURITY;
GRANT ALL ON TABLE public.inbound_emails TO service_role;

-- 6. RECHARGEMENT DU CACHE SCHÉMA POSTGREST
NOTIFY pgrst, 'reload schema';
