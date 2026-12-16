-- Odyssey Playground: a log of what happens in it, for the admins running the beta
-- (app/playground/admin/logs). Run this after 20261216030000_playground_security.sql (Supabase: SQL
-- editor, paste, Run).
--  - Each row is one thing that happened: something started, made, failed or refused, or deleted from
--    someone's Library. Signing in and the waitlist are already kept elsewhere (auth.users and
--    playground_access), so they aren't logged again.
--  - Only the site's server writes rows, with the project's secret key, through log_playground_event().
--    Admins can read every row; nobody else can read any.
--  - Rows are kept 90 days, then cleared out. Deleting an account deletes its rows.
--  - Admins can also read, for the log: everyone's Library files, and through the functions below who
--    has signed in, what's in each Library and how much GPU time each person has used. Nobody else's
--    access changes: people still see only their own.

create table public.playground_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('started', 'made', 'failed', 'refused', 'deleted')),
  -- what it was for: a picture, a video, either (Auto), or a video redrawn at 2K
  what text check (what in ('image', 'video', 'either', '2k')),
  -- the job it's about, once there is one
  job text check (job ~ '^[0-9a-f]{32}$'),
  -- what was asked for (on 'started' and 'refused')
  prompt text check (char_length(prompt) <= 2000),
  -- a few details: why it was refused or failed, its size, the GPU time it used
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 4000)
);

create index playground_events_by_time on public.playground_events (at desc);
create index playground_events_by_person on public.playground_events (user_id, at desc);
-- a job starts, is made and fails once each: asking again doesn't log it again
create unique index playground_events_once on public.playground_events (job, kind)
  where job is not null and kind in ('started', 'made', 'failed');

alter table public.playground_events enable row level security;

create policy "admins read the log" on public.playground_events
  for select to authenticated using ((select public.is_playground_admin()));

revoke all on public.playground_events from anon, authenticated;
grant select on public.playground_events to authenticated;
grant select, insert, delete on public.playground_events to service_role;

-- Notes one thing that happened. Only the site's server calls it. Now and then it also clears out rows
-- older than 90 days.
create function public.log_playground_event(
  person uuid,
  event_kind text,
  event_what text default null,
  event_job text default null,
  event_prompt text default null,
  event_detail jsonb default '{}'::jsonb
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into public.playground_events (user_id, kind, what, job, prompt, detail)
  values (person, event_kind, event_what, event_job, left(event_prompt, 2000), coalesce(event_detail, '{}'::jsonb))
  on conflict (job, kind) where job is not null and kind in ('started', 'made', 'failed') do nothing;
  if random() < 0.01 then
    delete from public.playground_events where at < now() - interval '90 days';
  end if;
end;
$$;

revoke execute on function public.log_playground_event(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.log_playground_event(uuid, text, text, text, text, jsonb) to service_role;

-- Admins: everyone who has signed in to the Playground, newest first, with where they stand, what's in
-- their Library now, the GPU time they've used since `since` (the start of the GPU day), and from the
-- log how many things they've made and how many didn't work, and when they last did anything. Anyone
-- else gets nothing back. (security definer: it reads auth.users and everyone's rows)
create function public.playground_admin_people(since timestamptz)
returns table (
  user_id uuid,
  email text,
  name text,
  status text,
  is_admin boolean,
  provider text,
  signed_up_at timestamptz,
  last_sign_in_at timestamptz,
  joined_at timestamptz,
  decided_at timestamptz,
  items integer,
  bytes bigint,
  gpu_seconds integer,
  made integer,
  failed integer,
  last_active_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    u.id,
    coalesce(a.email, u.email::text),
    coalesce(a.name, u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', u.raw_user_meta_data ->> 'user_name'),
    coalesce(a.status, 'new'),
    ad.user_id is not null,
    u.raw_app_meta_data ->> 'provider',
    u.created_at,
    u.last_sign_in_at,
    a.joined_at,
    a.decided_at,
    coalesce(i.n, 0)::integer,
    coalesce(i.b, 0)::bigint,
    coalesce(g.s, 0)::integer,
    coalesce(e.made, 0)::integer,
    coalesce(e.failed, 0)::integer,
    e.last_at
  from auth.users u
  left join public.playground_access a on a.user_id = u.id
  left join public.playground_admins ad on ad.user_id = u.id
  left join lateral (
    select count(*) as n, sum(it.bytes) as b from public.playground_items it where it.user_id = u.id
  ) i on true
  left join lateral (
    select sum(gu.seconds) as s from public.playground_gpu_use gu where gu.user_id = u.id and gu.started_at >= since
  ) g on true
  left join lateral (
    select count(*) filter (where ev.kind = 'made') as made, count(*) filter (where ev.kind = 'failed') as failed, max(ev.at) as last_at
    from public.playground_events ev where ev.user_id = u.id
  ) e on true
  where (select public.is_playground_admin()) and not coalesce(u.is_anonymous, false)
  order by u.created_at desc
  limit 5000;
$$;

-- Admins: the Library items that jobs `jobs` saved (up to 200), to show them in the log. Anyone else gets
-- nothing back.
create function public.playground_admin_items(jobs text[])
returns table (id uuid, user_id uuid, job text, kind text, type text, width integer, height integer, seconds real, made_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select it.id, it.user_id, it.job, it.kind, it.type, it.width, it.height, it.seconds, it.made_at
  from public.playground_items it
  where (select public.is_playground_admin()) and it.job = any (jobs[1:200]);
$$;

-- Admins: each of the last `days` days (Sydney time, at most 90), with how many things were started,
-- made (pictures, videos and 2K videos), failed and refused, and how many people started something.
-- Anyone else gets nothing back.
create function public.playground_admin_days(days integer default 14)
returns table (day date, started integer, images integer, videos integer, upscaled integer, failed integer, refused integer, people integer)
language sql
stable
security definer
set search_path = ''
as $$
  with span as (
    select d::date as day
    from generate_series(
      (now() at time zone 'Australia/Sydney')::date - (least(greatest(days, 1), 90) - 1),
      (now() at time zone 'Australia/Sydney')::date,
      interval '1 day'
    ) d
  )
  select
    s.day,
    (count(*) filter (where e.kind = 'started'))::integer,
    (count(*) filter (where e.kind = 'made' and e.what = 'image'))::integer,
    (count(*) filter (where e.kind = 'made' and e.what = 'video'))::integer,
    (count(*) filter (where e.kind = 'made' and e.what = '2k'))::integer,
    (count(*) filter (where e.kind = 'failed'))::integer,
    (count(*) filter (where e.kind = 'refused'))::integer,
    (count(distinct e.user_id) filter (where e.kind = 'started'))::integer
  from span s
  left join public.playground_events e
    on (e.at at time zone 'Australia/Sydney')::date = s.day
  where (select public.is_playground_admin())
  group by s.day
  order by s.day;
$$;

revoke execute on function public.playground_admin_people(timestamptz) from public, anon;
revoke execute on function public.playground_admin_items(text[]) from public, anon;
revoke execute on function public.playground_admin_days(integer) from public, anon;
grant execute on function public.playground_admin_people(timestamptz) to authenticated;
grant execute on function public.playground_admin_items(text[]) to authenticated;
grant execute on function public.playground_admin_days(integer) to authenticated;

-- Admins can read every Library file, so the log can show what was made. (People still read only their
-- own folder, under the policy in 20261216010000_playground_library.sql.)
create policy "admins read every Library file, for the log" on storage.objects
  for select to authenticated
  using (bucket_id = 'playground-library' and (select public.is_playground_admin()));
