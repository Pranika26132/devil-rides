-- ════════════════════════════════════════════════════════════════════════════
-- Test accounts for local development.
--
-- The database normally rejects every non-@duke.edu account. This adds a
-- small allowlist so a test address (for example a Gmail you own) can sign in
-- while you develop locally.
--
-- Two layers keep this out of production:
--   1. The app only lets these addresses through when TEST_EMAILS is set AND
--      it is not a production build (see lib/duke.ts). Never set TEST_EMAILS
--      on Vercel; production builds ignore it anyway.
--   2. This table can only be changed from the Supabase SQL Editor (or with
--      the secret key). Nobody can add themselves from the app.
--
-- To add a test address, run in the SQL Editor:
--   insert into public.test_emails (email) values ('you@example.com') on conflict do nothing;
-- To remove it:
--   delete from public.test_emails where email = 'you@example.com';
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.test_emails (
  email text primary key check (email = lower(trim(email)))
);

-- RLS on with no policies: app users can't read or change it.
alter table public.test_emails enable row level security;
revoke all on public.test_emails from anon, authenticated;

-- Duke address, or on the test allowlist.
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
  -- Guest (anonymous) accounts have no email and are allowed.
  if coalesce(new.email, '') <> '' and not public.is_allowed_email(new.email) then
    raise exception 'Devil Rides is only for @duke.edu email addresses.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create or replace function public.jwt_is_duke()
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.is_allowed_email(auth.jwt() ->> 'email');
$$;

revoke all on function public.is_allowed_email(text) from public, anon;
grant execute on function public.is_allowed_email(text) to authenticated;
