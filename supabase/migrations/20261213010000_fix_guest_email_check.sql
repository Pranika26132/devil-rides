-- ════════════════════════════════════════════════════════════════════════════
-- Fix: anonymous (guest) sign-ups failed with
--   "Devil Rides is only for @duke.edu email addresses." (23514)
-- because an older, strict version of public.enforce_duke_email() was in
-- place (e.g. 20261212010000_test_emails.sql was run after, or re-run).
--
-- This moves the check into a NEW function and trigger name that no older
-- migration touches, removes every trigger on auth.users that still calls the
-- old function, and makes the old function guest-safe too.
--
--   • Guests (no email, or empty email) are allowed.
--   • Any email that is set must be @duke.edu (or a local test address),
--     including a guest's pending email change from updateUser({ email }).
--
-- Safe to run more than once.
-- ════════════════════════════════════════════════════════════════════════════

-- Needed below; same definition as 20261212010000_test_emails.sql.
create table if not exists public.test_emails (
  email text primary key check (email = lower(trim(email)))
);
alter table public.test_emails enable row level security;
revoke all on public.test_emails from anon, authenticated;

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

-- The check. Only runs on values that are set and actually changed.
create or replace function public.enforce_allowed_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(new.email, '') <> ''
     and (tg_op = 'INSERT' or new.email is distinct from old.email)
     and not public.is_allowed_email(new.email) then
    raise exception 'Devil Rides is only for @duke.edu email addresses.'
      using errcode = 'check_violation';
  end if;
  if coalesce(new.email_change, '') <> ''
     and (tg_op = 'INSERT' or new.email_change is distinct from old.email_change)
     and not public.is_allowed_email(new.email_change) then
    raise exception 'Devil Rides is only for @duke.edu email addresses.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Old name, same guest-safe logic (in case anything else still calls it).
create or replace function public.enforce_duke_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(new.email, '') <> ''
     and (tg_op = 'INSERT' or new.email is distinct from old.email)
     and not public.is_allowed_email(new.email) then
    raise exception 'Devil Rides is only for @duke.edu email addresses.'
      using errcode = 'check_violation';
  end if;
  if coalesce(new.email_change, '') <> ''
     and (tg_op = 'INSERT' or new.email_change is distinct from old.email_change)
     and not public.is_allowed_email(new.email_change) then
    raise exception 'Devil Rides is only for @duke.edu email addresses.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Remove EVERY trigger on auth.users that calls the old function, whatever
-- its name, then install the new one.
do $$
declare
  t record;
begin
  for t in
    select tg.tgname
    from pg_trigger tg
    where tg.tgrelid = 'auth.users'::regclass
      and not tg.tgisinternal
      and tg.tgfoid = 'public.enforce_duke_email()'::regprocedure
  loop
    execute format('drop trigger if exists %I on auth.users', t.tgname);
  end loop;
end;
$$;

drop trigger if exists enforce_allowed_email on auth.users;
create trigger enforce_allowed_email
  before insert or update of email, email_change on auth.users
  for each row execute function public.enforce_allowed_email();

-- Trigger-only functions should not be callable directly.
revoke execute on function public.enforce_allowed_email(), public.enforce_duke_email()
  from public, anon, authenticated;
revoke all on function public.is_allowed_email(text) from public, anon;
grant execute on function public.is_allowed_email(text) to authenticated;

-- Check (should list only enforce_allowed_email, plus sync_verified_from_auth):
--   select tgname, tgfoid::regprocedure from pg_trigger
--   where tgrelid = 'auth.users'::regclass and not tgisinternal;
