-- Task 476: snapshot of the live rows just before the cut-over to places_build / places_publish.
-- Five empty tables, filled once by supabase/loads/*_task476_cutover_snapshot.sql and compared by
-- supabase/checks/places_cutover_compare_live_check.sql. No foreign key: a live row may go later.
-- The keys make a second load fail instead of changing the snapshot. Service only: RLS with no
-- policy, and nothing for anon or authenticated. No live table changes. Re-runnable.

create table if not exists public.places_cutover_cafes (
    id bigint primary key,
    name text,
    chain text,
    match_exclude text,
    work_friendly boolean,
    taken_at timestamptz not null default now()
);

create table if not exists public.places_cutover_cafe_sources (
    source text not null,
    source_id text not null,
    cafe_id bigint,
    taken_at timestamptz not null default now(),
    primary key (source, source_id)
);

create table if not exists public.places_cutover_match_reviews (
    source text not null,
    source_id text not null,
    candidate_cafe_id bigint,
    status text not null,
    taken_at timestamptz not null default now(),
    unique nulls not distinct (source, source_id, candidate_cafe_id)
);

create table if not exists public.places_cutover_field_sources (
    id bigint primary key,
    cafe_id bigint,
    field text,
    harvest_request_id bigint,
    taken_at timestamptz not null default now()
);

create table if not exists public.places_cutover_mentions (
    id bigint primary key,
    cafe_id bigint,
    taken_at timestamptz not null default now()
);

alter table public.places_cutover_cafes enable row level security;
alter table public.places_cutover_cafe_sources enable row level security;
alter table public.places_cutover_match_reviews enable row level security;
alter table public.places_cutover_field_sources enable row level security;
alter table public.places_cutover_mentions enable row level security;

revoke all on public.places_cutover_cafes from anon, authenticated;
revoke all on public.places_cutover_cafe_sources from anon, authenticated;
revoke all on public.places_cutover_match_reviews from anon, authenticated;
revoke all on public.places_cutover_field_sources from anon, authenticated;
revoke all on public.places_cutover_mentions from anon, authenticated;
