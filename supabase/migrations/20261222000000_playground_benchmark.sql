-- The Odyssey Pro benchmark's results, for the Playground's Benchmark page (lib/server/bench.ts). Run this
-- after 20261221020000_playground_ratings.sql (Supabase: SQL editor, paste, Run).
--  - One row for each picture the benchmark has made and judged: which model, which request, the seed, how
--    many of its checks passed, how long it took and how big it is. No pictures, and nothing about people.
--  - The benchmark sends them to /api/bench (app/api/bench/route.ts) with a secret only it and the site
--    have. Only the site's server reads or writes this table: there are no policies, so the publishable key
--    and signed-in people get nothing.
--  - Until this has been run, the Benchmark page shows the copy of the results kept with the site
--    (lib/bench-snapshot.json).

create table public.bench_pictures (
  -- lib/bench.ts: odyssey-pro, h3-image, flux2-dev, ...
  model text not null check (model ~ '^[a-z0-9][a-z0-9.-]{1,39}$'),
  -- the request's id in the prompt set, e.g. count-03
  request text not null check (request ~ '^[a-z]{2,12}-[0-9]{2,3}$'),
  seed bigint not null check (seed >= 0),
  kind text not null check (kind in ('text', 'count', 'position', 'attribute', 'multi', 'absence')),
  -- the words asked for, exactly as every model was given them
  prompt text not null check (char_length(prompt) between 1 and 400),
  checks_passed smallint not null check (checks_passed >= 0),
  checks_total smallint not null check (checks_total between 1 and 20),
  -- a person looked at the picture and changed what the judges said
  by_eye boolean not null default false,
  seconds real check (seconds is null or (seconds > 0 and seconds < 3600)),
  megapixels real check (megapixels is null or (megapixels > 0 and megapixels <= 64)),
  made_at timestamptz not null,
  published_at timestamptz not null default now(),
  primary key (model, request, seed),
  check (checks_passed <= checks_total)
);

alter table public.bench_pictures enable row level security;
revoke all on public.bench_pictures from anon, authenticated;
