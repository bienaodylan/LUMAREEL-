alter function public.guard_digital_ticket_paid_before_checkin() security invoker;
revoke all on function public.guard_digital_ticket_paid_before_checkin() from public, anon, authenticated;
