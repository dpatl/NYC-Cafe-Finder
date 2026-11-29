-- Richer documents and versioned, evidence-backed, idempotent cafe mentions (task 30).
-- Adds columns only; existing rows keep their values (new columns take defaults or null).
-- Re-runnable: every statement uses an if-not-exists form.

-- raw_meta: platform ids, engagement counts, comment permalinks, harvest run id; never usernames.
-- media_kind: tells a video post from a photo post within source_type 'video'.
-- content_hash: sha256 of body, so re-harvests can skip unchanged documents.
alter table documents
  add column if not exists raw_meta jsonb not null default '{}'::jsonb,
  add column if not exists media_kind text check (media_kind in ('video', 'photo', 'text')),
  add column if not exists content_hash text;

-- mention_key: stable key per document (normalized cafe name + location hint).
-- match_reasons / match_candidates: the mention's match review lives here, not in
-- cafe_match_reviews. superseded_*: old mentions are kept and flagged, never deleted.
alter table cafe_mentions
  add column if not exists extractor_version text,
  add column if not exists mention_key text,
  add column if not exists match_reasons jsonb not null default '{}'::jsonb,
  add column if not exists match_candidates jsonb not null default '[]'::jsonb,
  add column if not exists superseded_at timestamptz,
  add column if not exists superseded_by bigint references cafe_mentions (id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists cafe_mentions_doc_key_uidx
  on cafe_mentions using btree (document_id, mention_key)
  where (mention_key is not null);

create index if not exists cafe_mentions_active_cafe_id_idx
  on cafe_mentions using btree (cafe_id)
  where (superseded_at is null);
