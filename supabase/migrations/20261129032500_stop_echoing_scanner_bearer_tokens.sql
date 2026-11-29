create or replace function public.verify_lumareel_scanner_token(p_token text, p_event_id text default null)
returns jsonb
language plpgsql
security definer
set search_path to public
as $function$
declare
  v_gate public.scanner_tokens%rowtype;
begin
  select * into v_gate
  from public.scanner_tokens
  where token = p_token
    and is_revoked = false
    and expires_at > now();

  if not found then
    return jsonb_build_object('valid', false, 'error', 'Jeton invalide, révoqué ou expiré.');
  end if;

  if p_event_id is not null and p_event_id <> v_gate.event_id then
    return jsonb_build_object('valid', false, 'error', 'Jeton non autorisé pour cet événement.');
  end if;

  return jsonb_build_object(
    'valid', true,
    'event', jsonb_build_object(
      'id', v_gate.event_id,
      'title', v_gate.event_title,
      'artist', v_gate.artist,
      'venue', v_gate.venue,
      'date', v_gate.event_date,
      'time', v_gate.event_time
    ),
    'expiresAt', v_gate.expires_at
  );
end;
$function$;

revoke all on function public.verify_lumareel_scanner_token(text,text) from public, anon, authenticated;
grant execute on function public.verify_lumareel_scanner_token(text,text) to anon, authenticated, service_role;
