-- Odyssey Playground's projects: characters, a setting and a look that stay the same in everything made in
-- them (lib/server/projects.ts). Run this after 20261217010000_playground_agreements.sql (Supabase: SQL
-- editor, paste, Run).
--  - Each person has up to 10 projects, with up to 6 characters each. People can read their own projects and
--    nobody else's, and only the functions below write, each checking who is asking.
--  - Which project something in the Library was made in is a list of its own, so deleting a project leaves
--    what was made in it in the Library, and deleting something from the Library takes it off the list.
--  - Until this has been run, the Playground works as before and doesn't offer projects.

create table public.playground_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  setting text not null default '' check (char_length(setting) <= 600),
  look text not null default '' check (char_length(look) <= 300),
  -- [{"name": "...", "description": "..."}], tidied by save_playground_project()
  characters jsonb not null default '[]' check (jsonb_typeof(characters) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- so the list below can only pair a thing with a project of the same person's
  unique (id, user_id)
);

create index playground_projects_by_person on public.playground_projects (user_id, updated_at desc);

create table public.playground_project_items (
  item_id uuid primary key references public.playground_items (id) on delete cascade,
  project_id uuid not null,
  user_id uuid not null,
  foreign key (project_id, user_id) references public.playground_projects (id, user_id) on delete cascade
);

create index playground_project_items_by_project on public.playground_project_items (project_id);

alter table public.playground_projects enable row level security;
alter table public.playground_project_items enable row level security;

create policy "people see their own projects" on public.playground_projects
  for select to authenticated using (user_id = (select auth.uid()));
create policy "people see what's in their own projects" on public.playground_project_items
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.playground_projects from anon, authenticated;
revoke all on public.playground_project_items from anon, authenticated;
grant select on public.playground_projects to authenticated;
grant select on public.playground_project_items to authenticated;

-- Makes a project (`project` null) or changes one of the signed-in person's own, and returns its id. Only for
-- people let in (or admins).
create function public.save_playground_project(
  project uuid,
  name text,
  setting text,
  look text,
  characters jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := auth.uid();
  tidy jsonb;
  saved uuid;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (public.is_playground_admin() or exists (
    select 1 from public.playground_access a where a.user_id = me and a.status = 'approved'
  )) then
    raise exception 'not let in' using errcode = '42501';
  end if;
  if name is null or char_length(btrim(name)) not between 1 and 60 then
    raise exception 'bad name' using errcode = '22023';
  end if;
  if characters is null or jsonb_typeof(characters) <> 'array' or jsonb_array_length(characters) > 6 then
    raise exception 'bad characters' using errcode = '22023';
  end if;

  -- only a name and a description are kept, and both are needed
  if exists (
    select 1 from jsonb_array_elements(characters) c
    where jsonb_typeof(c) <> 'object'
      or char_length(btrim(coalesce(c ->> 'name', ''))) not between 1 and 60
      or char_length(btrim(coalesce(c ->> 'description', ''))) not between 1 and 400
  ) then
    raise exception 'bad characters' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('name', btrim(c ->> 'name'), 'description', btrim(c ->> 'description')) order by at), '[]')
  into tidy
  from jsonb_array_elements(characters) with ordinality as e (c, at);

  if project is not null then
    update public.playground_projects p
    set name = btrim(name), setting = btrim(coalesce(setting, '')), look = btrim(coalesce(look, '')), characters = tidy, updated_at = now()
    where p.id = project and p.user_id = me
    returning p.id into saved;
    if saved is null then
      raise exception 'no such project' using errcode = 'P0002';
    end if;
    return saved;
  end if;

  -- one at a time for each person, so two at once can't both be the tenth
  perform pg_advisory_xact_lock(hashtextextended('playground_projects:' || me::text, 0));
  -- 10 projects (lib/playground-projects.ts says the same)
  if (select count(*) from public.playground_projects p where p.user_id = me) >= 10 then
    raise exception 'too many projects' using errcode = 'P0001', hint = 'too_many_projects';
  end if;
  insert into public.playground_projects (user_id, name, setting, look, characters)
  values (me, btrim(name), btrim(coalesce(setting, '')), btrim(coalesce(look, '')), tidy)
  returning id into saved;
  return saved;
end;
$$;

-- Deletes one of the signed-in person's own projects. What was made in it stays in their Library.
create function public.delete_playground_project(project uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.playground_projects p where p.id = project and p.user_id = auth.uid();
  return found;
end;
$$;

-- Puts something from the signed-in person's own Library in one of their own projects, or in none
-- (`project` null). Says whether it could.
create function public.place_playground_item(item uuid, project uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.playground_items i where i.id = item and i.user_id = me) then
    return false;
  end if;
  if project is null then
    delete from public.playground_project_items x where x.item_id = item;
    return true;
  end if;
  if not exists (select 1 from public.playground_projects p where p.id = project and p.user_id = me) then
    return false;
  end if;
  insert into public.playground_project_items (item_id, project_id, user_id)
  values (item, project, me)
  on conflict (item_id) do update set project_id = excluded.project_id;
  return true;
end;
$$;

-- Admins: deletes someone's projects, when their access ends.
create function public.forget_playground_projects(person uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_playground_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  delete from public.playground_projects p where p.user_id = person;
end;
$$;

revoke execute on function public.save_playground_project(uuid, text, text, text, jsonb) from public, anon;
revoke execute on function public.delete_playground_project(uuid) from public, anon;
revoke execute on function public.place_playground_item(uuid, uuid) from public, anon;
revoke execute on function public.forget_playground_projects(uuid) from public, anon;
grant execute on function public.save_playground_project(uuid, text, text, text, jsonb) to authenticated;
grant execute on function public.delete_playground_project(uuid) to authenticated;
grant execute on function public.place_playground_item(uuid, uuid) to authenticated;
grant execute on function public.forget_playground_projects(uuid) to authenticated;
