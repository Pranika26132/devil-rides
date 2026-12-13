-- Sign-in no longer uses cross-device approval. Removes what
-- 20261212020000_login_requests.sql created (safe to run if it never ran).
drop function if exists public.create_login_request(text, text);
drop function if exists public.approve_login_request(uuid, text, text);
drop function if exists public.claim_login_request(uuid, text);
drop table if exists public.login_requests;
