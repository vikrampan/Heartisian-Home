-- Online payments with Razorpay, alongside the UPI QR that the team checks by hand. Settings choose which one
-- people use. With Razorpay a payment confirms the place straight away: the server checks every payment with
-- Razorpay before it calls payment_record, which both the booking page and Razorpay's webhook do (the webhook covers
-- people who close the page before we hear back), so it records each payment once, whichever arrives first.

alter table public.settings add column payment_method text not null default 'upi'
  check (payment_method in ('upi', 'razorpay'));

alter table public.registrations
  add column payment_method text check (payment_method in ('upi', 'razorpay')),
  -- the latest Razorpay order made for this booking (one per attempt to pay)
  add column rzp_order_id text,
  add column rzp_payment_id text unique,
  add column paid_inr int not null default 0,
  add column paid_at timestamptz,
  add column refunded_inr int not null default 0,
  add column refunded_at timestamptz;
create index registrations_by_order on public.registrations (rzp_order_id) where rzp_order_id is not null;

-- A paid workshop takes places only once there is a way to pay: Razorpay, or a UPI ID.
create or replace function public._interest_only(w public.workshops) returns boolean
language sql stable as $$
  select w.starts_on is null or w.fee_tba
    or (w.fee_inr > 0 and not exists (
      select 1 from public.settings where id = 1 and (payment_method = 'razorpay' or upi_id <> '')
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
    'pay_online', (select payment_method = 'razorpay' from public.settings where id = 1),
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

create or replace function public.booking(p jsonb) returns jsonb
language plpgsql as $$
declare
  r public.registrations;
  s public.settings;
  expired jsonb;
begin
  select * into r from public.registrations where token = p->>'token';
  if not found then raise exception 'booking_not_found'; end if;
  perform public._lock_workshop(r.workshop_id);
  expired := public._expire_holds(r.workshop_id);
  select * into r from public.registrations where id = r.id;
  select * into s from public.settings where id = 1;
  return jsonb_build_object(
    'registration', public._reg_out(r) - 'admin_note',
    'payment', jsonb_build_object(
      'method', s.payment_method, 'upi_id', s.upi_id, 'payee_name', s.payee_name, 'qr_url', nullif(s.upi_qr_url, '')
    ),
    'contact_email', nullif(s.reply_to, ''),
    'expired', expired
  );
end $$;

create or replace function public.admin_save_settings(p jsonb) returns jsonb
language sql as $$
  update public.settings set
    payment_method = coalesce(nullif(p->>'payment_method', ''), payment_method),
    upi_id = trim(coalesce(p->>'upi_id', '')),
    payee_name = trim(coalesce(p->>'payee_name', '')),
    upi_qr_url = trim(coalesce(p->>'upi_qr_url', '')),
    team_email = lower(trim(coalesce(p->>'team_email', ''))),
    reply_to = lower(trim(coalesce(p->>'reply_to', ''))),
    default_hold_hours = coalesce((p->>'default_hold_hours')::int, 48),
    updated_at = now()
  where id = 1;
  select to_jsonb(s) from public.settings s where id = 1;
$$;

-- Before paying online: the booking must be waiting for a payment. Called again with the Razorpay order's id once
-- the server has made the order, to keep it with the booking.
create function public.payment_start(p jsonb) returns jsonb
language plpgsql as $$
declare
  b record;
  r public.registrations;
begin
  b := public._booking_for_update(p->>'token');
  r := b.r;
  if r.status <> 'held' or r.amount_inr = 0 then raise exception 'not_awaiting_payment'; end if;
  if (select payment_method from public.settings where id = 1) <> 'razorpay' then raise exception 'online_payment_off'; end if;
  if nullif(p->>'order_id', '') is not null then
    update public.registrations set rzp_order_id = p->>'order_id', updated_at = now() where id = r.id returning * into r;
  end if;
  return jsonb_build_object('registration', public._reg_out(r), 'expired', b.expired);
end $$;

-- The booking a Razorpay payment belongs to: by the registration id we put in the order's notes, else by the order.
create function public._booking_for_payment(p jsonb) returns public.registrations
language plpgsql as $$
declare r public.registrations;
begin
  if nullif(p->>'registration_id', '') is not null then
    select * into r from public.registrations where id = (p->>'registration_id')::uuid;
  elsif nullif(p->>'order_id', '') is not null then
    select * into r from public.registrations where rzp_order_id = p->>'order_id';
  elsif nullif(p->>'payment_id', '') is not null then
    select * into r from public.registrations where rzp_payment_id = p->>'payment_id';
  end if;
  return r;
end $$;

-- A payment Razorpay has captured. outcome: confirmed · already_recorded · extra_payment (the place was already
-- paid for: the team refunds it) · paid_after_cancel (kept cancelled: the team refunds it or offers the place again).
create function public.payment_record(p jsonb) returns jsonb
language plpgsql as $$
declare
  r public.registrations;
  expired jsonb;
  prev text;
  pid text := p->>'payment_id';
  amount int := (p->>'amount_inr')::int;
  outcome text;
begin
  r := public._booking_for_payment(p);
  if r.id is null then raise exception 'registration_not_found'; end if;
  perform public._lock_workshop(r.workshop_id);
  expired := public._expire_holds(r.workshop_id);
  select * into r from public.registrations where id = r.id for update;
  prev := r.status;

  if r.rzp_payment_id = pid then
    outcome := 'already_recorded';
  elsif r.rzp_payment_id is not null or prev = 'confirmed' then
    outcome := 'extra_payment';
    perform public._log(r.id, 'razorpay', 'extra_payment', prev, prev, pid || ' · ₹' || amount);
  elsif prev = 'cancelled' then
    update public.registrations
    set payment_method = 'razorpay', rzp_payment_id = pid, rzp_order_id = coalesce(nullif(p->>'order_id', ''), rzp_order_id),
        paid_inr = amount, paid_at = now(), updated_at = now()
    where id = r.id returning * into r;
    outcome := 'paid_after_cancel';
    perform public._log(r.id, 'razorpay', 'paid_after_cancel', prev, prev, pid || ' · ₹' || amount);
  else
    -- waiting to pay, or a hold that ran out just before the payment went through: they have paid, so they are in
    update public.registrations
    set status = 'confirmed', confirmed_at = now(), hold_until = null, cancelled_at = null, cancel_reason = null,
        payment_method = 'razorpay', rzp_payment_id = pid,
        rzp_order_id = coalesce(nullif(p->>'order_id', ''), rzp_order_id), paid_inr = amount, paid_at = now(),
        updated_at = now()
    where id = r.id returning * into r;
    outcome := 'confirmed';
    perform public._log(r.id, 'razorpay', 'paid_online', prev, 'confirmed', pid || ' · ₹' || amount);
  end if;
  return jsonb_build_object('outcome', outcome, 'registration', public._reg_out(r), 'previous_status', prev, 'expired', expired);
end $$;

-- Something Razorpay told us that changes nothing but belongs in the booking's history: a failed attempt, a refund
-- that went through or failed.
create function public.payment_event(p jsonb) returns jsonb
language plpgsql as $$
declare r public.registrations;
begin
  r := public._booking_for_payment(p);
  if r.id is not null then
    perform public._log(r.id, 'razorpay', p->>'kind', r.status, r.status, left(coalesce(p->>'detail', ''), 300));
  end if;
  return jsonb_build_object('found', r.id is not null);
end $$;

-- A refund the team made from the admin (already accepted by Razorpay).
create function public.admin_refund_record(p jsonb) returns jsonb
language plpgsql as $$
declare
  r public.registrations;
  amount int := (p->>'amount_inr')::int;
begin
  select * into r from public.registrations where id = (p->>'id')::uuid for update;
  if not found then raise exception 'registration_not_found'; end if;
  if amount < 1 or amount > r.paid_inr - r.refunded_inr then raise exception 'refund_too_large'; end if;
  update public.registrations
  set refunded_inr = refunded_inr + amount, refunded_at = now(), updated_at = now()
  where id = r.id returning * into r;
  perform public._log(r.id, coalesce(p->>'actor', 'admin'), 'refund', r.status, r.status,
                      concat_ws(' · ', '₹' || amount, p->>'refund_id', nullif(trim(coalesce(p->>'note', '')), '')));
  return jsonb_build_object('registration', public._reg_out(r));
end $$;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('payment_start', '_booking_for_payment', 'payment_record', 'payment_event', 'admin_refund_record')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
