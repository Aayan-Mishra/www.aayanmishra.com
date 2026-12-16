-- Odyssey Playground's Library: what each person has made. Run this after
-- 20261216000000_playground_access.sql (Supabase: SQL editor, paste, Run).
--  - The list is the table below. People can read their own rows and nobody else's, only the functions
--    below write, each checking who is asking, and each person's Library holds at most 200 MB.
--  - The files are in a private Storage bucket, "playground-library", in a folder for each person:
--    <user id>/<job>.<ext>. People can read their own folder and nothing else. Nobody can upload: only
--    the site's server stores and deletes files, with the project's secret key (lib/server/storage.ts).

create table public.playground_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- the Odyssey Pro job that made it: saving the same job twice keeps the first
  job text not null unique check (job ~ '^[0-9a-f]{32}$'),
  kind text not null check (kind in ('image', 'video')),
  type text not null check (type in ('image/webp', 'image/png', 'image/jpeg', 'video/mp4')),
  prompt text not null default '' check (char_length(prompt) <= 2000),
  width integer not null default 0 check (width between 0 and 20000),
  height integer not null default 0 check (height between 0 and 20000),
  seconds real not null default 0 check (seconds between 0 and 600),
  bytes integer not null check (bytes > 0),
  made_at timestamptz not null default now(),
  check ((kind = 'video') = (type = 'video/mp4'))
);

create index playground_items_by_person on public.playground_items (user_id, made_at desc);

alter table public.playground_items enable row level security;

create policy "people see what they made" on public.playground_items
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.playground_items from anon, authenticated;
grant select on public.playground_items to authenticated;

-- Adds something the signed-in person made to their Library and returns its id. Only for people let
-- in (or admins), and only while their Library has room.
create function public.save_playground_item(
  job text,
  kind text,
  type text,
  prompt text,
  width integer,
  height integer,
  seconds real,
  bytes integer
) returns uuid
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

  select i.id into saved from public.playground_items i where i.job = job and i.user_id = me;
  if saved is not null then
    return saved;
  end if;

  -- 200 MB (lib/server/library.ts LIBRARY_LIMIT_BYTES says the same)
  if (select coalesce(sum(i.bytes), 0) from public.playground_items i where i.user_id = me) + bytes > 209715200 then
    raise exception 'library full' using errcode = 'P0001', hint = 'library_full';
  end if;

  insert into public.playground_items (user_id, job, kind, type, prompt, width, height, seconds, bytes)
  values (me, job, kind, type, left(coalesce(prompt, ''), 2000), greatest(width, 0), greatest(height, 0), greatest(seconds, 0), bytes)
  returning id into saved;
  return saved;
end;
$$;

-- Takes one of the signed-in person's own things out of their Library, and says which file to delete.
create function public.delete_playground_item(item uuid)
returns table (item_owner uuid, item_job text, item_type text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
    delete from public.playground_items i
    where i.id = item and i.user_id = auth.uid()
    returning i.user_id, i.job, i.type;
end;
$$;

-- Admins: empties someone's Library (when their access ends), and says which files to delete.
create function public.forget_playground_items(person uuid)
returns table (item_job text, item_type text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_playground_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
    delete from public.playground_items i
    where i.user_id = person
    returning i.job, i.type;
end;
$$;

revoke execute on function public.save_playground_item(text, text, text, text, integer, integer, real, integer) from public, anon;
revoke execute on function public.delete_playground_item(uuid) from public, anon;
revoke execute on function public.forget_playground_items(uuid) from public, anon;
grant execute on function public.save_playground_item(text, text, text, text, integer, integer, real, integer) to authenticated;
grant execute on function public.delete_playground_item(uuid) to authenticated;
grant execute on function public.forget_playground_items(uuid) to authenticated;

-- The bucket for the files: private, pictures and videos only, up to 50 MB each.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('playground-library', 'playground-library', false, 52428800, array['image/webp', 'image/png', 'image/jpeg', 'video/mp4'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Each person can read the files in their own folder. There's no rule for uploading, changing or
-- deleting, so only the site's server (which bypasses these rules with the secret key) can.
create policy "people read their own Library files" on storage.objects
  for select to authenticated
  using (bucket_id = 'playground-library' and (storage.foldername(name))[1] = (select auth.uid())::text);
