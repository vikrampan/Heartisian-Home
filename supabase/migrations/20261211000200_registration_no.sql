-- A short registration number people can quote (shown as HH-1001), and the "your place is held, please pay" email
-- held back while someone is paying online: it goes out only if they leave the payment unfinished.

create sequence public.registration_no_seq start 1001;
alter table public.registrations add column reg_no int unique;
-- existing registrations get numbers in the order they came in
with ordered as (select id, row_number() over (order by created_at, id) as n from public.registrations)
update public.registrations r set reg_no = 1000 + o.n from ordered o where r.id = o.id;
select setval('public.registration_no_seq', greatest(1001, coalesce((select max(reg_no) + 1 from public.registrations), 1001)), false);
alter table public.registrations alter column reg_no set default nextval('public.registration_no_seq');
alter table public.registrations alter column reg_no set not null;
alter sequence public.registration_no_seq owned by public.registrations.reg_no;
revoke all on sequence public.registration_no_seq from public, anon, authenticated;
grant usage, select on sequence public.registration_no_seq to service_role;

-- true while the "please pay" email waits: set when someone goes straight on to pay online
alter table public.registrations add column held_mail_pending boolean not null default false;

create function public.held_mail_defer(p jsonb) returns jsonb
language plpgsql as $$
begin
  update public.registrations set held_mail_pending = true where id = (p->>'id')::uuid and status = 'held';
  return jsonb_build_object('ok', true);
end $$;

-- They left the payment unfinished: the waiting email, once (null if it has gone out, or they have paid since).
create function public.held_mail_take(p jsonb) returns jsonb
language plpgsql as $$
declare r public.registrations;
begin
  update public.registrations set held_mail_pending = false
  where token = p->>'token' and held_mail_pending and status = 'held'
  returning * into r;
  if r.id is null then return jsonb_build_object('registration', null); end if;
  return jsonb_build_object('registration', public._reg_out(r));
end $$;

-- Waiting emails for people who closed the page without paying or coming back (the daily job, and each new registration).
create function public.held_mail_due(p jsonb) returns jsonb
language plpgsql as $$
declare
  r public.registrations;
  found jsonb := '[]'::jsonb;
begin
  for r in
    update public.registrations set held_mail_pending = false
    where held_mail_pending and status = 'held' and created_at < now() - interval '15 minutes'
    returning *
  loop
    found := found || jsonb_build_array(public._reg_out(r));
  end loop;
  return jsonb_build_object('registrations', found);
end $$;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('held_mail_defer', 'held_mail_take', 'held_mail_due')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
