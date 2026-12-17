-- Odyssey Playground: before using it, people confirm they've read and accepted the Privacy Policy, the
-- Terms of Service and the Testing Policy (components/playground/agree.tsx). Run this after
-- 20261217000000_playground_reserve.sql (Supabase: SQL editor, paste, Run).
--  - One row for each version someone has accepted, and when. The version is AGREEMENT in
--    lib/playground-policies.ts, changed whenever people should accept them again.
--  - People accept for themselves, through accept_playground_policies(), and only once they're let in (or
--    are an admin). They can read their own rows, and admins can read everyone's. Nobody can change or
--    delete a row; deleting an account deletes its rows.
--  - Until this has been run, the site lets people in without asking.

create table public.playground_agreements (
  user_id uuid not null references auth.users (id) on delete cascade,
  version text not null check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  accepted_at timestamptz not null default now(),
  primary key (user_id, version)
);

alter table public.playground_agreements enable row level security;

create policy "see your own agreements, or everyone's as an admin" on public.playground_agreements
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_playground_admin()));

revoke all on public.playground_agreements from anon, authenticated;
grant select on public.playground_agreements to authenticated;

-- Records that the signed-in person has accepted version `policy_version`, and returns when they did
-- (the first time, if they already had).
create function public.accept_playground_policies(policy_version text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  accepted timestamptz;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if policy_version is null or policy_version !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'bad version' using errcode = '22023';
  end if;
  if not (public.is_playground_admin() or exists (
    select 1 from public.playground_access a where a.user_id = me and a.status = 'approved'
  )) then
    raise exception 'not let in' using errcode = '42501';
  end if;

  insert into public.playground_agreements (user_id, version)
  values (me, policy_version)
  on conflict do nothing;

  select g.accepted_at into accepted
  from public.playground_agreements g
  where g.user_id = me and g.version = policy_version;
  return accepted;
end;
$$;

revoke execute on function public.accept_playground_policies(text) from public, anon;
grant execute on function public.accept_playground_policies(text) to authenticated;
