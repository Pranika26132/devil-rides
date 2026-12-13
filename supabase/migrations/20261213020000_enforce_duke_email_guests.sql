-- ════════════════════════════════════════════════════════════════════════════
-- Fix: "Database error creating anonymous user". The @duke.edu check on
-- auth.users rejected guests (Supabase anonymous sign-ins), who have no email.
--
-- public.enforce_duke_email() now:
--   • allows guests (no email / empty email, e.g. is_anonymous = true)
--   • requires @duke.edu for any email that is set (test_emails still allowed)
--   • requires @duke.edu for a pending email change, which is how a guest
--     verifies (supabase.auth.updateUser({ email }))
-- Only values that are set and actually changed are checked.
--
-- The trigger keeps its name (enforce_duke_email) and function; it is
-- recreated only to also fire on email_change, where Supabase stores the
-- address a guest is verifying.
--
-- Safe to run more than once.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.test_emails (
  email text primary key check (email = lower(trim(email)))
);
alter table public.test_emails enable row level security;
revoke all on public.test_emails from anon, authenticated;

-- Duke address, or on the local-dev test allowlist.
create or replace function public.is_allowed_email(email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_duke_email(email)
      or exists (select 1 from public.test_emails t where t.email = lower(trim(email)));
$$;

create or replace function public.enforce_duke_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A guest (anonymous user) has no email: nothing to check.
  if coalesce(new.email, '') <> ''
     and (tg_op = 'INSERT' or new.email is distinct from old.email)
     and not public.is_allowed_email(new.email) then
    raise exception 'Devil Rides is only for @duke.edu email addresses.'
      using errcode = 'check_violation';
  end if;

  -- A guest verifying via updateUser({ email }): the pending address.
  if coalesce(new.email_change, '') <> ''
     and (tg_op = 'INSERT' or new.email_change is distinct from old.email_change)
     and not public.is_allowed_email(new.email_change) then
    raise exception 'Devil Rides is only for @duke.edu email addresses.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

-- Same trigger name and function; now also fires on email_change.
drop trigger if exists enforce_duke_email on auth.users;
create trigger enforce_duke_email
  before insert or update of email, email_change on auth.users
  for each row execute function public.enforce_duke_email();

-- If an earlier fix added a second copy of this check, remove it.
drop trigger if exists enforce_allowed_email on auth.users;
drop function if exists public.enforce_allowed_email();

revoke execute on function public.enforce_duke_email() from public, anon, authenticated;
revoke all on function public.is_allowed_email(text) from public, anon;
grant execute on function public.is_allowed_email(text) to authenticated;
