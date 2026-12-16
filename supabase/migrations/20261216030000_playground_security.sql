-- Security before the Playground opens up. Run this after 20261216020000_playground_gpu_share.sql
-- (Supabase: SQL editor, paste, Run).
--  1. Rate limits every server instance shares (lib/server/rate-limit.ts). Each instance used to count
--     in its own memory, so spreading requests across instances got around the limits. Only the site's
--     server reads or writes them, with the project's secret key. What's counted is scrambled before it
--     gets here (never an IP address or account id as it is), and counts are cleared after about a week.
--  2. Joining the waitlist: an invite only lets someone in if their email is confirmed (Google and GitHub
--     confirm it), so an account with someone else's unconfirmed email can't take their invite, and
--     guest (anonymous) accounts can't join at all.

-- 1. Rate limits: hits in fixed windows (a minute, an hour, a day...) for each thing counted.
create table public.rate_limits (
  bucket text not null check (char_length(bucket) between 1 and 128),
  window_seconds integer not null check (window_seconds between 1 and 604800),
  window_start timestamptz not null,
  hits integer not null default 0,
  constraint rate_limits_pkey primary key (bucket, window_seconds, window_start)
);

create index rate_limits_by_time on public.rate_limits (window_start);

alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant select, insert, update, delete on public.rate_limits to service_role;

-- Counts one hit for `bucket` in each of its windows (`windows[i]` seconds, at most `maxes[i]` hits), and
-- says whether this hit is within every limit. Hits over a limit still count, so a flood stays refused
-- until its window ends.
create function public.hit_rate_limit(bucket text, windows integer[], maxes integer[])
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  i integer;
  began timestamptz;
  n integer;
  allowed boolean := true;
begin
  if bucket is null or char_length(bucket) not between 1 and 128 or windows is null or maxes is null
     or cardinality(windows) <> cardinality(maxes) or cardinality(windows) not between 1 and 4 then
    raise exception 'bad limit' using errcode = '22023';
  end if;
  for i in 1 .. cardinality(windows) loop
    if windows[i] is null or windows[i] not between 1 and 604800 or maxes[i] is null or maxes[i] < 1 then
      raise exception 'bad limit' using errcode = '22023';
    end if;
    began := to_timestamp(floor(extract(epoch from now()) / windows[i]) * windows[i]);
    insert into public.rate_limits as r (bucket, window_seconds, window_start, hits)
    values (bucket, windows[i], began, 1)
    on conflict on constraint rate_limits_pkey do update set hits = r.hits + 1
    returning r.hits into n;
    if n > maxes[i] then
      allowed := false;
    end if;
  end loop;
  -- now and then, clear out windows that have long ended
  if random() < 0.01 then
    delete from public.rate_limits r where r.window_start < now() - interval '8 days';
  end if;
  return allowed;
end;
$$;

-- How many hits `bucket` has in its current window of `window_seconds`, without counting one.
create function public.rate_limit_hits(bucket text, window_seconds integer)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select r.hits from public.rate_limits r
    where r.bucket = $1 and r.window_seconds = $2
      and r.window_start = to_timestamp(floor(extract(epoch from now()) / $2) * $2)
  ), 0);
$$;

revoke execute on function public.hit_rate_limit(text, integer[], integer[]) from public, anon, authenticated;
revoke execute on function public.rate_limit_hits(text, integer) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, integer[], integer[]) to service_role;
grant execute on function public.rate_limit_hits(text, integer) to service_role;

-- 2. Joining the waitlist (replaces the first version; same name and arguments, so the site needs no
-- change). Puts the person asking on the waitlist, or lets them straight in if their confirmed email
-- was invited. Their name and email come from their account, not from what they send. Joining again
-- only updates the note, and only while they're still waiting. Returns their status.
create or replace function public.join_playground_waitlist(note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  account auth.users%rowtype;
  invited boolean;
  result text;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select * into account from auth.users where id = uid;
  if account.id is null or coalesce(account.is_anonymous, false) then
    raise exception 'sign in with Google or GitHub first' using errcode = '42501';
  end if;
  invited := account.email_confirmed_at is not null
    and exists (select 1 from public.playground_invites where email = lower(account.email));
  insert into public.playground_access as a (user_id, email, name, note, status, decided_at)
  values (
    uid,
    account.email,
    left(coalesce(
      account.raw_user_meta_data ->> 'full_name',
      account.raw_user_meta_data ->> 'name',
      account.raw_user_meta_data ->> 'user_name'
    ), 120),
    nullif(left(btrim(note), 280), ''),
    case when invited then 'approved' else 'waiting' end,
    case when invited then now() end
  )
  on conflict (user_id) do update
    set note = excluded.note
    where a.status = 'waiting'
  returning status into result;
  return coalesce(result, (select status from public.playground_access where user_id = uid));
end;
$$;

-- Admins: let an email in (replaces the first version; same name and arguments). Someone already on the
-- list is let in now only if that's their account's confirmed email; otherwise the invite waits for
-- them to sign in and join. Returns 'approved' or 'invited'.
create or replace function public.invite_to_playground(address text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean text := lower(btrim(address));
begin
  if not public.is_playground_admin() then
    raise exception 'only an admin can do that' using errcode = '42501';
  end if;
  if clean !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(clean) > 254 then
    raise exception 'that doesn''t look like an email address';
  end if;
  insert into public.playground_invites (email) values (clean) on conflict do nothing;
  update public.playground_access a
    set status = 'approved', decided_at = now()
    from auth.users u
    where u.id = a.user_id and lower(u.email) = clean and u.email_confirmed_at is not null
      and a.status <> 'approved';
  return case when found then 'approved' else 'invited' end;
end;
$$;
