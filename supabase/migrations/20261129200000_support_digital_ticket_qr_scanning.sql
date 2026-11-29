-- Keep an auditable scan log for digital tickets whose IDs are text.
CREATE TABLE IF NOT EXISTS public.digital_ticket_scan_logs (
  id bigserial PRIMARY KEY,
  ticket_id text NOT NULL,
  ticket_serial text,
  token_or_serial text NOT NULL,
  event_id text NOT NULL,
  agent_name text NOT NULL,
  result text NOT NULL,
  message text NOT NULL,
  scanned_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS digital_ticket_scan_logs_ticket_id_idx
  ON public.digital_ticket_scan_logs (ticket_id, scanned_at DESC);
CREATE INDEX IF NOT EXISTS digital_ticket_scan_logs_event_id_idx
  ON public.digital_ticket_scan_logs (event_id, scanned_at DESC);

ALTER TABLE public.digital_ticket_scan_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.digital_ticket_scan_logs FROM anon, authenticated;
GRANT ALL ON public.digital_ticket_scan_logs TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.digital_ticket_scan_logs_id_seq TO service_role;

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
AS $function$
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

  -- Digital tickets are stored in public.tickets and have text IDs.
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

  -- Printed tickets remain in public.print_tickets.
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
$function$;