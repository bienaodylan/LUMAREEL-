insert into public.ticket_delivery_log(order_id,status,recipient,initiated_at,sent_at,updated_at)
select distinct on(o.id) o.id,'sent',lower(e.recipient),coalesce(e.sent_at,now()),coalesce(e.sent_at,now()),now()
from public.transactional_emails e join public.orders o on o.reference=e.order_ref
where e.type='ticket_delivery' and e.status='sent'
on conflict(order_id) do nothing;
