-- Task 511: held match reviews, an input of the places build.
-- Service only: RLS with no policy, and nothing for anon or authenticated. No existing table
-- changes and no row is written. Re-runnable.

-- State: one row per held key. The build reads it and never writes it.
create table if not exists public.cafe_match_holds (
    source text not null check (source in ('overture', 'osm')),
    source_id text not null,
    record jsonb not null,
    reviews jsonb not null check (jsonb_typeof(reviews) = 'array' and reviews <> '[]'::jsonb),
    held_by text,
    held_at timestamptz default now(),
    primary key (source, source_id)
);

alter table public.cafe_match_holds enable row level security;

revoke all on public.cafe_match_holds from anon, authenticated;
