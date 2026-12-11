-- A third way to take payments: 'both'. People pay online with Razorpay (confirmed straight away), or, if they
-- prefer, pay to the team's own UPI ID and send the reference, which the team matches by hand as before.

alter table public.settings drop constraint settings_payment_method_check;
alter table public.settings add constraint settings_payment_method_check
  check (payment_method in ('upi', 'razorpay', 'both'));

-- A paid workshop takes places only once there is a way to pay: Razorpay, or a UPI ID.
create or replace function public._interest_only(w public.workshops) returns boolean
language sql stable as $$
  select w.starts_on is null or w.fee_tba
    or (w.fee_inr > 0 and not exists (
      select 1 from public.settings where id = 1 and (payment_method <> 'upi' or upi_id <> '')
    ))
$$;

create or replace function public._workshop_json(w public.workshops) returns jsonb
language sql stable as $$
  select to_jsonb(w) || jsonb_build_object(
    'seats_taken', public._seats_taken(w.id),
    'seats_left', greatest(w.seats - public._seats_taken(w.id), 0),
    'waitlist', (select count(*) from public.registrations r where r.workshop_id = w.id and r.status = 'waitlisted'),
    'dates_tba', w.starts_on is null,
    'interest_only', public._interest_only(w),
    'pay_online', (select payment_method <> 'upi' from public.settings where id = 1),
    'closes_at', public._closes_at(w),
    'hold_hours_effective', coalesce(w.hold_hours, (select default_hold_hours from public.settings where id = 1)),
    'registration_open', w.status = 'published' and now() < coalesce(public._closes_at(w), 'infinity'::timestamptz),
    'trainers', coalesce((
      select jsonb_agg(to_jsonb(t) order by wt.sort, t.sort, t.name)
      from public.workshop_trainers wt join public.trainers t on t.id = wt.trainer_id
      where wt.workshop_id = w.id
    ), '[]'::jsonb)
  )
$$;

create or replace function public.payment_start(p jsonb) returns jsonb
language plpgsql as $$
declare
  b record;
  r public.registrations;
begin
  b := public._booking_for_update(p->>'token');
  r := b.r;
  if r.status <> 'held' or r.amount_inr = 0 then raise exception 'not_awaiting_payment'; end if;
  if (select payment_method from public.settings where id = 1) = 'upi' then raise exception 'online_payment_off'; end if;
  if nullif(p->>'order_id', '') is not null then
    update public.registrations set rzp_order_id = p->>'order_id', updated_at = now() where id = r.id returning * into r;
  end if;
  return jsonb_build_object('registration', public._reg_out(r), 'expired', b.expired);
end $$;

-- A UPI payment reference: only while the UPI QR is offered (on its own, or next to Razorpay).
create or replace function public.submit_payment(p jsonb) returns jsonb
language plpgsql as $$
declare
  b record;
  r public.registrations;
  ref text := trim(coalesce(p->>'reference', ''));
begin
  b := public._booking_for_update(p->>'token');
  r := b.r;
  if r.status <> 'held' or r.amount_inr = 0 then raise exception 'not_awaiting_payment'; end if;
  if (select payment_method from public.settings where id = 1) = 'razorpay' then raise exception 'upi_payment_off'; end if;
  if length(ref) < 4 or length(ref) > 64 then raise exception 'invalid_reference'; end if;
  update public.registrations
  set status = 'verifying', payment_reference = ref, payment_submitted_at = now(), updated_at = now()
  where id = r.id returning * into r;
  perform public._log(r.id, 'participant', 'payment_submitted', 'held', 'verifying', ref);
  return jsonb_build_object('registration', public._reg_out(r), 'expired', b.expired);
end $$;
