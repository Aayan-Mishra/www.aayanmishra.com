-- Odyssey Playground: admins use the reserve first. Run this after 20261216040000_playground_logs.sql
-- (Supabase: SQL editor, paste, Run).
--  - Part of the day's GPU time is kept back from everyone else (lib/server/gpu-budget.ts). What admins make
--    comes out of it first, and only once they've used it all do they draw on the time everyone shares.
--  - What admins make is booked in playground_gpu_use like everyone else's (lib/server/gpu-share.ts), with
--    no share to stop it. This adds up how much of the day's time they've used, so the site knows how much
--    of the reserve is left.
--  - Only the site's server may ask, with the project's secret key. Until this has been run, the site keeps
--    the whole reserve back, as before.

create function public.playground_reserve_used(since timestamptz)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(u.seconds), 0)::integer
  from public.playground_gpu_use u
  join public.playground_admins a on a.user_id = u.user_id
  where u.started_at >= since;
$$;

revoke execute on function public.playground_reserve_used(timestamptz) from public, anon, authenticated;
grant execute on function public.playground_reserve_used(timestamptz) to service_role;
