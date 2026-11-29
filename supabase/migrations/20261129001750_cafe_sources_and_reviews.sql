-- Per-source identity for cafes, so DOHMH, Overture, OSM and later map sources can all
-- attach to one cafe and refreshes are idempotent. Re-runnable.

alter table cafes
  add column if not exists website text,
  add column if not exists opening_hours text;

-- cafe_id is null only while a match review is pending.
create table if not exists cafe_sources (
  id bigint generated always as identity primary key,
  cafe_id bigint references cafes (id) on delete restrict,
  source text not null check (source in ('dohmh', 'overture', 'osm')),
  source_id text not null,
  name text,
  confidence real,
  raw jsonb not null default '{}'::jsonb,
  fetched_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, source_id)
);

create index if not exists cafe_sources_cafe_id_idx on cafe_sources using btree (cafe_id);

create table if not exists cafe_match_reviews (
  id bigint generated always as identity primary key,
  source text not null,
  source_id text not null,
  candidate_cafe_id bigint references cafes (id) on delete set null,
  score real,
  reasons jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'merged', 'new', 'rejected')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique nulls not distinct (source, source_id, candidate_cafe_id),
  foreign key (source, source_id) references cafe_sources (source, source_id)
);

-- RLS on, no policies (same as the rest of the product tables).
alter table cafe_sources enable row level security;
alter table cafe_match_reviews enable row level security;

-- Backfill one dohmh source row per existing DOHMH cafe.
insert into cafe_sources (cafe_id, source, source_id, name)
select id, 'dohmh', camis, name from cafes where camis is not null
on conflict (source, source_id) do nothing;
