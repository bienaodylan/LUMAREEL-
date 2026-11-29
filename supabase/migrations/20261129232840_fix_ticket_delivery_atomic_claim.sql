create or replace function public.claim_lumareel_ticket_delivery(p_order_id text,p_recipient text,p_admin_user_id text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_row public.ticket_delivery_log%rowtype; v_rows integer:=0;
begin
  insert into public.ticket_delivery_log(order_id,status,recipient,initiated_by)
  values(p_order_id,'sending',lower(p_recipient),p_admin_user_id)
  on conflict(order_id) do update set status='sending',recipient=lower(excluded.recipient),
    initiated_by=excluded.initiated_by,initiated_at=now(),sent_at=null,
    provider_message_id=null,last_error=null,updated_at=now()
  where public.ticket_delivery_log.status='failed';
  get diagnostics v_rows=row_count;
  select * into v_row from public.ticket_delivery_log where order_id=p_order_id;
  return jsonb_build_object('claimed',v_rows>0,'status',v_row.status,'recipient',v_row.recipient,
    'sent_at',v_row.sent_at,'initiated_at',v_row.initiated_at);
end; $$;
revoke all on function public.claim_lumareel_ticket_delivery(text,text,text) from public,anon,authenticated;
grant execute on function public.claim_lumareel_ticket_delivery(text,text,text) to service_role;
