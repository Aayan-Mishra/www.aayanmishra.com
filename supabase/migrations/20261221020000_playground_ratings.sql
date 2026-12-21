-- Thumbs up or down on what people make in Odyssey Playground, with what was off about it, for the admins
-- running the beta (app/playground/admin/logs). Run this after 20261221010000_playground_references.sql
-- (Supabase: SQL editor, paste, Run).
--  - One rating for each thing made, from the person who made it, and they can change it or take it back.
--  - People can read their own ratings and admins can read everyone's. Only the function below writes, and
--    it checks who is asking and that the thing is theirs.
--  - Ratings are kept 90 days, like the log, even if the thing is deleted from the Library. Deleting an
--    account deletes its ratings.
--  - Until this has been run, the Playground works as before and doesn't ask for ratings.

create table public.playground_ratings (
  -- the job that made it, as in the log
  job text primary key check (job ~ '^[0-9a-f]{32}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid references public.playground_items (id) on delete set null,
  kind text not null check (kind in ('image', 'video')),
  good boolean not null,
  -- what was off about it (lib/playground-ratings.ts), only with a thumbs down
  reasons text[] not null default '{}' check (cardinality(reasons) <= 10 and not (good and cardinality(reasons) > 0)),
  rated_at timestamptz not null default now()
);

create index playground_ratings_by_person on public.playground_ratings (user_id, rated_at desc);
create index playground_ratings_by_time on public.playground_ratings (rated_at desc);
create index playground_ratings_by_item on public.playground_ratings (item_id);

alter table public.playground_ratings enable row level security;

create policy "people see their own ratings, admins everyone's" on public.playground_ratings
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_playground_admin()));

revoke all on public.playground_ratings from anon, authenticated;
grant select on public.playground_ratings to authenticated;

-- Rates one of the signed-in person's own things, or takes the rating back if `good` is null. True if it's
-- theirs. Only for people let in (or admins). It also clears out ratings older than 90 days.
create function public.rate_playground_item(item uuid, good boolean, reasons text[] default '{}')
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := auth.uid();
  made record;
  why text[];
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (public.is_playground_admin() or exists (
    select 1 from public.playground_access a where a.user_id = me and a.status = 'approved'
  )) then
    raise exception 'not let in' using errcode = '42501';
  end if;

  delete from public.playground_ratings r where r.rated_at < now() - interval '90 days';

  select i.job, i.kind into made from public.playground_items i where i.id = item and i.user_id = me;
  if not found then
    return false;
  end if;
  if good is null then
    delete from public.playground_ratings r where r.job = made.job and r.user_id = me;
    return true;
  end if;

  -- each reason once, a short word each; none with a thumbs up
  select coalesce(array_agg(distinct x.reason), '{}') into why
  from unnest(case when good then '{}'::text[] else coalesce(reasons, '{}') end) as x(reason);
  if cardinality(why) > 10 or exists (select 1 from unnest(why) as x(reason) where x.reason is null or x.reason !~ '^[a-z]{1,20}$') then
    raise exception 'bad reasons' using errcode = '22023';
  end if;

  insert into public.playground_ratings as r (job, user_id, item_id, kind, good, reasons)
  values (made.job, me, item, made.kind, good, why)
  on conflict (job) do update
    set good = excluded.good, reasons = excluded.reasons, item_id = excluded.item_id, rated_at = now()
    where r.user_id = me;
  return true;
end;
$$;

-- Admins: how many pictures and videos got a thumbs up ('+'), a thumbs down ('-') and each reason, in the
-- last `days` days (at most 90). Anyone else gets nothing back.
create function public.playground_admin_ratings(days integer default 30)
returns table (kind text, what text, n integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.kind, x.what, count(*)::integer
  from public.playground_ratings r
  cross join lateral unnest(case when r.good then array['+'] else array['-'] || r.reasons end) as x(what)
  where (select public.is_playground_admin())
    and r.rated_at >= now() - make_interval(days => least(greatest(days, 1), 90))
  group by r.kind, x.what;
$$;

revoke execute on function public.rate_playground_item(uuid, boolean, text[]) from public, anon;
revoke execute on function public.playground_admin_ratings(integer) from public, anon;
grant execute on function public.rate_playground_item(uuid, boolean, text[]) to authenticated;
grant execute on function public.playground_admin_ratings(integer) to authenticated;
