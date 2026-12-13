-- ════════════════════════════════════════════════════════════════════════════
-- Cross-device sign-in.
--
-- 1. The browser you're signing in on creates a request with a random secret.
--    Only a SHA-256 hash of the secret is stored here; the secret itself stays
--    in that browser's localStorage.
-- 2. The email link points at /auth/confirm/<request id>. Opening it does
--    nothing until you tap a button (Duke's email scanner opens links).
-- 3. On another device, "Approve" verifies the link and parks the new session
--    on the request, signed in as the email's owner. Only that owner can
--    approve, and only their own request.
-- 4. The waiting browser polls with its secret. The first claim gets the
--    session and wipes it from this table; later claims get nothing.
--
-- Requests expire after 10 minutes. An approved request must be claimed within
-- 5 minutes. Nobody can read this table directly.
--
-- Needs public.is_allowed_email from 20261212010000_test_emails.sql.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.login_requests (
  id            uuid primary key default gen_random_uuid(),
  email         text not null check (email = lower(trim(email))),
  secret_hash   bytea not null,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'claimed')),
  access_token  text,
  refresh_token text,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '10 minutes',
  approved_at   timestamptz,
  claimed_at    timestamptz
);
create index if not exists login_requests_email_idx on public.login_requests (email, created_at desc);

-- RLS on with no policies, and no table grants: only the functions below touch it.
alter table public.login_requests enable row level security;
revoke all on public.login_requests from anon, authenticated;

-- ── Create (anyone; Duke emails only; rate-limited) ─────────────────────────
create or replace function public.create_login_request(p_email text, p_secret text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_id uuid;
begin
  if not public.is_allowed_email(v_email) then
    raise exception 'Devil Rides is only for @duke.edu email addresses.' using errcode = 'check_violation';
  end if;
  if p_secret is null or length(p_secret) < 32 then
    raise exception 'Invalid sign-in request.' using errcode = 'check_violation';
  end if;
  if (select count(*) from public.login_requests
      where email = v_email and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many sign-in attempts. Wait a few minutes and try again.' using errcode = 'check_violation';
  end if;

  -- Housekeeping: drop old requests.
  delete from public.login_requests where created_at < now() - interval '1 day';

  insert into public.login_requests (email, secret_hash)
  values (v_email, sha256(convert_to(p_secret, 'UTF8')))
  returning id into v_id;
  return v_id;
end;
$$;

-- ── Approve (signed in as the email's owner, via the link) ──────────────────
-- Called with the session that verifying the link just created; it stores that
-- session on the request for the waiting browser. Returns true if approved.
create or replace function public.approve_login_request(p_id uuid, p_access_token text, p_refresh_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(auth.jwt() ->> 'email');
begin
  if auth.uid() is null or not public.is_allowed_email(v_email) then
    return false;
  end if;
  update public.login_requests
     set status = 'approved',
         access_token = p_access_token,
         refresh_token = p_refresh_token,
         approved_at = now()
   where id = p_id
     and email = v_email
     and status = 'pending'
     and expires_at > now();
  return found;
end;
$$;

-- ── Claim (the waiting browser, with its secret) ────────────────────────────
-- status: 'pending' (keep waiting), 'approved' (tokens returned, now used up),
-- 'claimed' (already used), 'expired', or 'invalid' (wrong id or secret).
create or replace function public.claim_login_request(p_id uuid, p_secret text)
returns table (status text, access_token text, refresh_token text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.login_requests%rowtype;
begin
  select * into r from public.login_requests l
   where l.id = p_id and l.secret_hash = sha256(convert_to(coalesce(p_secret, ''), 'UTF8'))
   for update;
  if not found then
    return query select 'invalid'::text, null::text, null::text;
    return;
  end if;

  if r.status = 'claimed' then
    return query select 'claimed'::text, null::text, null::text;
  elsif r.status = 'approved' and r.approved_at > now() - interval '5 minutes' then
    update public.login_requests l
       set status = 'claimed', claimed_at = now(), access_token = null, refresh_token = null
     where l.id = r.id;
    return query select 'approved'::text, r.access_token, r.refresh_token;
  elsif r.status = 'pending' and r.expires_at > now() then
    return query select 'pending'::text, null::text, null::text;
  else
    -- Expired (never approved, or approved but not claimed in time): wipe tokens.
    update public.login_requests l set access_token = null, refresh_token = null where l.id = r.id;
    return query select 'expired'::text, null::text, null::text;
  end if;
end;
$$;

revoke all on function public.create_login_request(text, text) from public;
revoke all on function public.approve_login_request(uuid, text, text) from public;
revoke all on function public.claim_login_request(uuid, text) from public;
grant execute on function public.create_login_request(text, text) to anon, authenticated;
grant execute on function public.approve_login_request(uuid, text, text) to authenticated;
grant execute on function public.claim_login_request(uuid, text) to anon, authenticated;
