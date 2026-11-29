create or replace function public.guard_digital_ticket_paid_before_checkin()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_payment_status text;
begin
  if new.status = 'used' and old.status is distinct from 'used' then
    select o.payment_status into v_payment_status
    from public.orders o
    where o.id = new.order_id
    for share;

    if coalesce(v_payment_status, '') <> 'completed' then
      raise exception 'PAIEMENT_NON_CONFIRME: ce billet ne peut pas être validé tant que le paiement de la commande n’est pas confirmé.'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_digital_ticket_paid_before_checkin on public.tickets;
create trigger trg_guard_digital_ticket_paid_before_checkin
before update of status on public.tickets
for each row execute function public.guard_digital_ticket_paid_before_checkin();

comment on function public.guard_digital_ticket_paid_before_checkin() is
'Prevents digital ticket check-in unless the linked order payment is completed.';
