-- The waiting "please pay" email is only for a place that is still held. Once a registration moves on (paid, confirmed,
-- cancelled, expired), the flag clears, so a place offered again later never gets a stray "please pay" email.

create function public._held_mail_clear() returns trigger
language plpgsql as $$
begin
  new.held_mail_pending := false;
  return new;
end $$;

create trigger registrations_held_mail_clear
  before update of status on public.registrations
  for each row when (new.status <> 'held' and new.held_mail_pending)
  execute function public._held_mail_clear();

revoke all on function public._held_mail_clear() from public, anon, authenticated;

update public.registrations set held_mail_pending = false where status <> 'held' and held_mail_pending;
