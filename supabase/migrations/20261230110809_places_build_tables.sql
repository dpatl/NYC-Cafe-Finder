-- Task 467: landing, state and shadow tables for the acyclic places build.
-- Service only: RLS with no policy, and nothing for anon or authenticated. No existing column or
-- row changes; `harvest_requests` only gains incoming foreign keys. Re-runnable.

-- Landing: one table per source, written only by that source's step.
create table if not exists public.dohmh_places (
    source_id text primary key,
    name text not null,
    raw jsonb not null,
    harvest_request_id bigint references public.harvest_requests (id),
    first_seen_at timestamptz not null default now(),
    last_seen_at timestamptz not null default now()
);

create table if not exists public.overture_places (
    source_id text primary key,
    name text not null,
    raw jsonb not null,
    harvest_request_id bigint references public.harvest_requests (id),
    first_seen_at timestamptz not null default now(),
    last_seen_at timestamptz not null default now()
);

create table if not exists public.osm_places (
    source_id text primary key,
    name text not null,
    raw jsonb not null,
    harvest_request_id bigint references public.harvest_requests (id),
    first_seen_at timestamptz not null default now(),
    last_seen_at timestamptz not null default now()
);

-- State: inputs the build reads and never writes. Cafe ids have no foreign key to cafes, because
-- a new cafe may be pinned by hand before it is published.
create table if not exists public.cafe_identity (
    source text not null check (source in ('dohmh', 'overture', 'osm')),
    source_id text not null,
    cafe_id bigint not null,
    pinned_by text,
    pinned_at timestamptz default now(),
    primary key (source, source_id)
);

create table if not exists public.match_decisions (
    source text not null,
    source_id text not null,
    candidate_cafe_id bigint,
    decision text not null check (decision in ('merged', 'new', 'rejected')),
    decided_by text,
    decided_at timestamptz default now(),
    notes text,
    unique nulls not distinct (source, source_id, candidate_cafe_id)
);

create table if not exists public.cafe_overrides (
    cafe_id bigint not null,
    field text not null check (field in (
        'name', 'address', 'borough', 'zipcode', 'phone', 'website', 'latitude', 'longitude',
        'opening_hours'
    )),
    value text,
    reason text not null,
    created_at timestamptz not null default now(),
    primary key (cafe_id, field)
);

-- Shadow: the build's output, replaced whole by each build. Columns mirror cafes (build-owned
-- ones only), cafe_sources, cafe_field_sources and cafe_match_reviews, live defaults included for
-- raw, reasons and status.
create table if not exists public.places_build_cafes (
    build_id uuid not null,
    id bigint not null,
    camis text,
    name text not null,
    address text,
    borough text,
    zipcode text,
    phone text,
    website text,
    latitude double precision,
    longitude double precision,
    opening_hours text,
    source text,
    last_inspection_date date,
    neighborhood_code text
);

create table if not exists public.places_build_sources (
    build_id uuid not null,
    cafe_id bigint,
    source text not null,
    source_id text not null,
    name text,
    confidence real,
    raw jsonb not null default '{}'::jsonb
);

create table if not exists public.places_build_field_sources (
    build_id uuid not null,
    cafe_id bigint not null,
    field text not null,
    value text,
    source text not null,
    source_record_id text,
    fetched_at timestamptz,
    harvest_request_id bigint,
    notes text
);

create table if not exists public.places_build_reviews (
    build_id uuid not null,
    source text not null,
    source_id text not null,
    candidate_cafe_id bigint,
    score real,
    reasons jsonb not null default '{}'::jsonb,
    status text not null default 'pending'
);

alter table public.dohmh_places enable row level security;
alter table public.overture_places enable row level security;
alter table public.osm_places enable row level security;
alter table public.cafe_identity enable row level security;
alter table public.match_decisions enable row level security;
alter table public.cafe_overrides enable row level security;
alter table public.places_build_cafes enable row level security;
alter table public.places_build_sources enable row level security;
alter table public.places_build_field_sources enable row level security;
alter table public.places_build_reviews enable row level security;

revoke all on public.dohmh_places from anon, authenticated;
revoke all on public.overture_places from anon, authenticated;
revoke all on public.osm_places from anon, authenticated;
revoke all on public.cafe_identity from anon, authenticated;
revoke all on public.match_decisions from anon, authenticated;
revoke all on public.cafe_overrides from anon, authenticated;
revoke all on public.places_build_cafes from anon, authenticated;
revoke all on public.places_build_sources from anon, authenticated;
revoke all on public.places_build_field_sources from anon, authenticated;
revoke all on public.places_build_reviews from anon, authenticated;
