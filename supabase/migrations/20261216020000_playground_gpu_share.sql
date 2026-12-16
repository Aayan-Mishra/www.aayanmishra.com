-- Odyssey Playground: each person's daily share of the GPU time. Run this after
-- 20261216010000_playground_library.sql (Supabase: SQL editor, paste, Run).
--  - Everyone shares one daily allowance of GPU time (lib/server/gpu-budget.ts). So that one person can't
--    use it all, each person also gets a share of it each day (lib/server/gpu-share.ts: 10 minutes unless
--    PLAYGROUND_SHARE_MINUTES says otherwise). Admins have no share of their own.
--  - Each row is one thing someone started: what it booked when it started, and what it counts for once
--    it has finished (what it used, never more than it booked).
--  - Only the site's server books and settles, with the project's secret key, so nobody can change their
--    own count. People can read their own rows. Rows older than two days are cleared out: only the
--    current day counts.

create table public.playground_gpu_use (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- the job it started, once it has: Odyssey Pro's, or a 2K upscale's
  job text unique check (job ~ '^[0-9a-f]{32}$'),
  -- seconds of the daily allowance (a second on the full GPU counts as two): what it booked, and what it
  -- counts for now
  booked integer not null check (booked between 1 and 7200),
  seconds integer not null check (seconds >= 0 and seconds <= booked),
  settled boolean not null default false,
  started_at timestamptz not null default now()
);

create index playground_gpu_use_by_person on public.playground_gpu_use (user_id, started_at desc);
create index playground_gpu_use_by_time on public.playground_gpu_use (started_at);

alter table public.playground_gpu_use enable row level security;

create policy "people see their own GPU use" on public.playground_gpu_use
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.playground_gpu_use from anon, authenticated;
grant select on public.playground_gpu_use to authenticated;
grant select, insert, update, delete on public.playground_gpu_use to service_role;

-- Books `cost` seconds of `person`'s share, if what they've used since `since` leaves room for it within
-- `share`. Returns the booking's id, or null if there isn't room. Each person's bookings go one at a
-- time, so two started together can't both squeeze into the last of a share.
create function public.book_playground_gpu(person uuid, cost integer, share integer, since timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  booking uuid;
begin
  if person is null or since is null or cost is null or cost not between 1 and 7200 or share is null then
    raise exception 'bad booking' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('playground_gpu:' || person::text, 0));

  delete from public.playground_gpu_use u where u.started_at < now() - interval '2 days';

  if (select coalesce(sum(u.seconds), 0) from public.playground_gpu_use u
      where u.user_id = person and u.started_at >= since) + cost > share then
    return null;
  end if;

  insert into public.playground_gpu_use (user_id, booked, seconds)
  values (person, cost, cost)
  returning id into booking;
  return booking;
end;
$$;

-- Once a job has finished or failed, sets what it counts for: `used` seconds if the Space measured them,
-- otherwise how long it has been since it was booked, times `factor` (2 for the full GPU). Never more
-- than it booked, and only once.
create function public.settle_playground_gpu(job_id text, used integer, factor real)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.playground_gpu_use u
  set seconds = least(u.booked, greatest(0, coalesce(
        used,
        ceil(extract(epoch from now() - u.started_at) * greatest(coalesce(factor, 1), 0))::integer
      ))),
      settled = true
  where u.job = job_id and not u.settled;
end;
$$;

revoke execute on function public.book_playground_gpu(uuid, integer, integer, timestamptz) from public, anon, authenticated;
revoke execute on function public.settle_playground_gpu(text, integer, real) from public, anon, authenticated;
grant execute on function public.book_playground_gpu(uuid, integer, integer, timestamptz) to service_role;
grant execute on function public.settle_playground_gpu(text, integer, real) to service_role;
