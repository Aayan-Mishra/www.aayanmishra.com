-- Reference pictures kept in an Odyssey Playground project, to use again in what's made in it, and a picture
-- for each of its characters (lib/server/projects.ts). Run this after 20261221000000_playground_projects.sql
-- (Supabase: SQL editor, paste, Run).
--  - A project keeps up to 8, and one for each character. Each is either one of the person's own Library
--    pictures (deleting it there takes it off here too) or a picture from their device, whose file is in
--    their own folder in the "playground-library" bucket: <user id>/<file>-ref.jpg.
--  - People can read their own and nobody else's, and only the functions below write, each checking who is
--    asking. Admins can't read them.
--  - Until this has been run, the Playground works as before and doesn't offer to keep references in projects.

create table public.playground_project_references (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  user_id uuid not null,
  item_id uuid references public.playground_items (id) on delete cascade,
  file text unique check (file ~ '^[0-9a-f]{32}$'),
  -- a character's picture, which the character has the id of ("picture"), not one of the 8
  for_character boolean not null default false,
  created_at timestamptz not null default now(),
  -- one or the other
  check ((item_id is null) <> (file is null)),
  unique (project_id, item_id, for_character),
  foreign key (project_id, user_id) references public.playground_projects (id, user_id) on delete cascade
);

create index playground_project_references_by_person on public.playground_project_references (user_id, created_at);
create index playground_project_references_by_item on public.playground_project_references (item_id);

alter table public.playground_project_references enable row level security;

create policy "people see their own projects' references" on public.playground_project_references
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.playground_project_references from anon, authenticated;
grant select on public.playground_project_references to authenticated;

-- Keeps a picture in one of the signed-in person's own projects: `item` from their Library, or `file`, the
-- name the server is about to store one under, as a reference or for a character. Returns its id. Only for
-- people let in (or admins).
create function public.add_playground_reference(project uuid, item uuid, file text, for_character boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := auth.uid();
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
  if (item is null) = (file is null) then
    raise exception 'one picture at a time' using errcode = '22023';
  end if;
  -- one at a time for each project, so two at once can't both be the eighth
  perform 1 from public.playground_projects p where p.id = project and p.user_id = me for update;
  if not found then
    raise exception 'no such project' using errcode = 'P0002';
  end if;
  if item is not null then
    if not exists (select 1 from public.playground_items i where i.id = item and i.user_id = me and i.kind = 'image') then
      raise exception 'no such picture' using errcode = 'P0002';
    end if;
    -- already there
    select r.id into saved from public.playground_project_references r where r.project_id = project and r.item_id = item and r.for_character = for_character;
    if saved is not null then
      return saved;
    end if;
  end if;
  -- 8 to a project (lib/playground-references.ts says the same), and one for each of its 6 characters, with
  -- room for new ones to be stored before the old ones they replace are taken away
  if (select count(*) from public.playground_project_references r where r.project_id = project and r.for_character = for_character)
    >= (case when for_character then 12 else 8 end)
  then
    raise exception 'too many references' using errcode = 'P0001', hint = 'too_many_references';
  end if;
  insert into public.playground_project_references (project_id, user_id, item_id, file, for_character)
  values (project, me, item, file, for_character)
  returning id into saved;
  update public.playground_projects p set updated_at = now() where p.id = project;
  return saved;
end;
$$;

-- Makes or changes a project, as before (…_playground_projects.sql), with a picture for each character: the id
-- of one kept for a character in the same project. A character with a picture doesn't need a description.
create or replace function public.save_playground_project(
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

  if exists (select 1 from jsonb_array_elements(characters) c where jsonb_typeof(c) <> 'object') then
    raise exception 'bad characters' using errcode = '22023';
  end if;
  -- only a name, a description and a picture are kept, and only a picture that's in this project for a character
  select coalesce(jsonb_agg(
    jsonb_build_object('name', btrim(coalesce(c ->> 'name', '')), 'description', btrim(coalesce(c ->> 'description', '')))
      || case when exists (
        select 1 from public.playground_project_references r
        where r.id::text = c ->> 'picture' and r.project_id = project and r.user_id = me and r.for_character
      ) then jsonb_build_object('picture', c ->> 'picture') else '{}' end
    order by at), '[]')
  into tidy
  from jsonb_array_elements(characters) with ordinality as e (c, at);
  -- a name is needed, and a description, a picture, or both
  if exists (
    select 1 from jsonb_array_elements(tidy) c
    where char_length(c ->> 'name') not between 1 and 60
      or char_length(c ->> 'description') > 400
      or (c ->> 'description' = '' and not c ? 'picture')
  ) then
    raise exception 'bad characters' using errcode = '22023';
  end if;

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

-- Takes one of the signed-in person's own references out of its project, and says which file to delete, if it
-- had one of its own.
create function public.remove_playground_reference(reference uuid)
returns table (ref_owner uuid, ref_file text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
    delete from public.playground_project_references r
    where r.id = reference and r.user_id = auth.uid()
    returning r.user_id, r.file;
end;
$$;

-- Admins: takes away everything someone kept in their projects (when their access ends), and says which files
-- to delete.
create function public.forget_playground_references(person uuid)
returns table (ref_file text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_playground_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
    delete from public.playground_project_references r
    where r.user_id = person
    returning r.file;
end;
$$;

revoke execute on function public.add_playground_reference(uuid, uuid, text, boolean) from public, anon;
revoke execute on function public.remove_playground_reference(uuid) from public, anon;
revoke execute on function public.forget_playground_references(uuid) from public, anon;
grant execute on function public.add_playground_reference(uuid, uuid, text, boolean) to authenticated;
grant execute on function public.remove_playground_reference(uuid) to authenticated;
grant execute on function public.forget_playground_references(uuid) to authenticated;
