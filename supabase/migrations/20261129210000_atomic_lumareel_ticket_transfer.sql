-- Transfer a digital ticket in one database transaction, preventing a lost or duplicated pass.
CREATE OR REPLACE FUNCTION public.transfer_lumareel_ticket(
  p_ticket_id text,
  p_sender_email text,
  p_recipient_name text,
  p_recipient_email text,
  p_new_ticket_id text,
  p_new_token text,
  p_new_serial text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_old public.tickets%rowtype;
  v_new public.tickets%rowtype;
BEGIN
  SELECT * INTO v_old
  FROM public.tickets
  WHERE id = p_ticket_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Billet introuvable.' USING ERRCODE = 'P0002';
  END IF;

  IF lower(v_old.holder_email) <> lower(p_sender_email) THEN
    RAISE EXCEPTION 'Ce billet ne vous appartient pas.' USING ERRCODE = '42501';
  END IF;

  IF v_old.status <> 'valid' THEN
    RAISE EXCEPTION 'Ce billet a déjà été utilisé ou transféré.' USING ERRCODE = '23505';
  END IF;

  IF lower(v_old.holder_email) = lower(p_recipient_email) THEN
    RAISE EXCEPTION 'Le destinataire doit être un autre compte.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.tickets (
    id, order_id, order_ref, event_id, event_title, event_date, event_time,
    event_venue, category_id, category_name, serial_number, token,
    holder_name, holder_email, status, issued_at
  ) VALUES (
    p_new_ticket_id, v_old.order_id, v_old.order_ref, v_old.event_id,
    v_old.event_title, v_old.event_date, v_old.event_time, v_old.event_venue,
    v_old.category_id, v_old.category_name, p_new_serial, p_new_token,
    p_recipient_name, lower(p_recipient_email), 'valid', now()
  )
  RETURNING * INTO v_new;

  UPDATE public.tickets
  SET status = 'cancelled'
  WHERE id = v_old.id AND status = 'valid';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Le billet a changé d’état. Relance le transfert.' USING ERRCODE = '40001';
  END IF;

  RETURN jsonb_build_object('ticket', to_jsonb(v_new), 'revokedTicketId', v_old.id);
END;
$function$;

REVOKE ALL ON FUNCTION public.transfer_lumareel_ticket(text,text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_lumareel_ticket(text,text,text,text,text,text,text) TO service_role;