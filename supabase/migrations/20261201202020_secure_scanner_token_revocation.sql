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
GRANT EXECUTE ON FUNCTION public.revoke_lumareel_scanner_token(text, text) TO authenticated;
