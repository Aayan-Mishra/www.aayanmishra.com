-- Odyssey Playground: who may use it. Invite-only: people sign in (Google or GitHub), join the
-- waitlist, and an admin lets them in or declines them. An admin can also let someone in by email
-- before they've signed up.
--
-- Nothing here can be written to directly. The tables have row-level security and no write
-- policies, and the site's keys can't insert, update or delete in them. Every change goes through
-- the three functions below, which check who's asking:
--   join_playground_waitlist(note)          anyone signed in: puts themselves on the list
--   decide_playground_access(user, status)  admins only: lets someone in, declines, or puts back
--   invite_to_playground(email)             admins only: lets an email in, now or when they sign up
--
-- After the first sign-in, make yourself an admin in the SQL editor (it's the only way to become one):
--   insert into public.playground_admins (user_id) select id from auth.users where email = 'you@example.com';

-- who's an admin. No policies, so the site's keys can't read or change it at all.
create table public.playground_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.playground_admins enable row level security;

-- one row per person who has joined the waitlist
create table public.playground_access (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  name text,
  note text check (char_length(note) <= 280),
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'declined')),
  joined_at timestamptz not null default now(),
  decided_at timestamptz
);
alter table public.playground_access enable row level security;
create index playground_access_status on public.playground_access (status, joined_at);

-- emails let in before they've signed up (lower case)
create table public.playground_invites (
  email text primary key check (email = lower(email)),
  invited_at timestamptz not null default now()
);
alter table public.playground_invites enable row level security;

-- Is the person asking an admin? (security definer: it reads playground_admins, which they can't)
create function public.is_playground_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.playground_admins where user_id = (select auth.uid()));
$$;

-- People see their own row; admins see everyone's. Nobody writes except through the functions.
create policy "see your own place, or all of them as an admin"
  on public.playground_access for select
  to authenticated
  using (user_id = (select auth.uid()) or (select public.is_playground_admin()));

create policy "admins see the invites"
  on public.playground_invites for select
  to authenticated
  using ((select public.is_playground_admin()));

-- belt and braces: the site's keys get no write access to these tables at all
revoke all on public.playground_admins, public.playground_access, public.playground_invites from anon, authenticated;
grant select on public.playground_access, public.playground_invites to authenticated;

-- Puts the person asking on the waitlist (or lets them straight in if their email was invited).
-- Their name and email come from their account, not from what they send. Joining again only
-- updates the note, and only while they're still waiting. Returns their status.
create function public.join_playground_waitlist(note text default null)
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
  invited := exists (select 1 from public.playground_invites where email = lower(account.email));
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

-- Admins only: let someone in ('approved'), decline them ('declined'), or put them back on the
-- list ('waiting').
create function public.decide_playground_access(person uuid, decision text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_playground_admin() then
    raise exception 'only an admin can do that' using errcode = '42501';
  end if;
  if decision not in ('waiting', 'approved', 'declined') then
    raise exception 'unknown decision %', decision;
  end if;
  update public.playground_access
    set status = decision,
        decided_at = case when decision = 'waiting' then null else now() end
    where user_id = person;
end;
$$;

-- Admins only: let an email in. If they're already on the list they're let in now; otherwise
-- they're let in as soon as they sign in and join. Returns 'approved' or 'invited'.
create function public.invite_to_playground(address text)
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
  update public.playground_access
    set status = 'approved', decided_at = now()
    where lower(email) = clean and status <> 'approved';
  return case when found then 'approved' else 'invited' end;
end;
$$;

-- Admins only: take back an invite that hasn't been used.
create function public.uninvite_from_playground(address text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_playground_admin() then
    raise exception 'only an admin can do that' using errcode = '42501';
  end if;
  delete from public.playground_invites where email = lower(btrim(address));
end;
$$;

-- Only signed-in people may call the functions (Postgres lets everyone call new functions otherwise).
revoke execute on function
  public.is_playground_admin(),
  public.join_playground_waitlist(text),
  public.decide_playground_access(uuid, text),
  public.invite_to_playground(text),
  public.uninvite_from_playground(text)
from public, anon;
grant execute on function
  public.is_playground_admin(),
  public.join_playground_waitlist(text),
  public.decide_playground_access(uuid, text),
  public.invite_to_playground(text),
  public.uninvite_from_playground(text)
to authenticated;
