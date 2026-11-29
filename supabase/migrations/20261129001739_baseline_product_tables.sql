-- Baseline of the product schema as it exists in project uxyvxepuscjnqdboptzg (2026-11-29).
-- Applying it to the live database is a no-op; applying it to an empty database recreates
-- the product tables. factory_* tables are not part of the product schema.

create table if not exists content_creators (
  id bigint generated always as identity primary key,
  name text not null,
  niche text,
  tiktok_handle text,
  instagram_handle text,
  youtube_handle text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  description text
);

create table if not exists cafes (
  id bigint generated always as identity primary key,
  camis text unique,
  name text not null,
  chain text,
  location_count integer,
  category text,
  is_airport boolean not null default false,
  work_friendly boolean,
  address text,
  borough text,
  zipcode text,
  phone text,
  latitude double precision,
  longitude double precision,
  neighborhood_code text,
  last_inspection_date date,
  not_yet_inspected boolean not null default false,
  source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists documents (
  id bigint generated always as identity primary key,
  source_type text not null check (source_type in ('reddit', 'blog', 'video', 'review', 'other')),
  source_name text,
  url text not null unique,
  creator_id bigint references content_creators (id) on delete set null,
  title text,
  body text,
  published_at timestamptz,
  collected_at timestamptz not null default now(),
  processed_at timestamptz
);

create index if not exists documents_creator_id_idx on documents using btree (creator_id);
create index if not exists documents_unprocessed_idx on documents using btree (collected_at)
  where (processed_at is null);

create table if not exists cafe_mentions (
  id bigint generated always as identity primary key,
  document_id bigint not null references documents (id) on delete cascade,
  cafe_id bigint references cafes (id) on delete set null,
  raw_name text not null,
  location_hint text,
  attributes jsonb not null default '{}'::jsonb,
  sentiment text,
  evidence text,
  match_score real,
  needs_review boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists cafe_mentions_cafe_id_idx on cafe_mentions using btree (cafe_id);
create index if not exists cafe_mentions_document_id_idx on cafe_mentions using btree (document_id);

-- Staging table for raw DOHMH JSON payloads.
create table if not exists _cafes_raw (
  payload jsonb,
  fetched_at timestamptz not null default now()
);

-- RLS on, no policies: only the service role can read or write.
alter table cafes enable row level security;
alter table content_creators enable row level security;
alter table documents enable row level security;
alter table cafe_mentions enable row level security;
alter table _cafes_raw enable row level security;
