-- Idempotent manual ticket delivery tracking. Existing orders/tickets are not modified.
create table if not exists public.ticket_delivery_log (
  order_id text primary key references public.orders(id) on delete cascade,
  status text not null check (status in ('sending','sent','failed')),
  recipient text not null,
  initiated_by text,
  initiated_at timestamptz not null default now(),
  sent_at timestamptz,
  provider_message_id text,
  last_error text,
  updated_at timestamptz not null default now()
);
alter table public.ticket_delivery_log enable row level security;
revoke all on public.ticket_delivery_log from anon, authenticated;
grant all on public.ticket_delivery_log to service_role;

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

create or replace function public.finish_lumareel_ticket_delivery(p_order_id text,p_status text,p_provider_message_id text default null,p_error text default null)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_status not in ('sent','failed') then raise exception 'Statut de livraison invalide.'; end if;
  update public.ticket_delivery_log set status=p_status,
    sent_at=case when p_status='sent' then now() else null end,
    provider_message_id=p_provider_message_id,last_error=left(p_error,1000),updated_at=now()
  where order_id=p_order_id and status='sending';
  if not found then raise exception 'Aucune livraison en cours pour cette commande.'; end if;
end; $$;
revoke all on function public.finish_lumareel_ticket_delivery(text,text,text,text) from public,anon,authenticated;
grant execute on function public.finish_lumareel_ticket_delivery(text,text,text,text) to service_role;

insert into public.ticket_delivery_log(order_id,status,recipient,initiated_at,sent_at,updated_at)
select distinct on(o.id) o.id,'sent',lower(e.recipient),coalesce(e.sent_at,now()),coalesce(e.sent_at,now()),now()
from public.transactional_emails e join public.orders o on o.reference=e.order_ref
where e.type='ticket_delivery' and e.status='sent'
on conflict(order_id) do nothing;
