-- Task 71: flag cafes rows that are not cafes, or whose whole name is a generic phrase,
-- instead of deleting them (owner rule: never delete from cafes).
-- match_exclude: null (an ordinary cafe), 'not_a_cafe' (left out of mention matching and
-- handle naming) or 'generic_name' (never names a venue by handle, never auto-matched).
-- match_exclude_reason: one plain phrase saying why. Re-runnable (if-not-exists forms).
alter table cafes
  add column if not exists match_exclude text,
  add column if not exists match_exclude_reason text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'cafes_match_exclude_check'
  ) then
    alter table cafes add constraint cafes_match_exclude_check check (
      (match_exclude is null and match_exclude_reason is null)
      or (match_exclude in ('not_a_cafe', 'generic_name')
          and match_exclude_reason is not null
          and length(btrim(match_exclude_reason)) > 0)
    );
  end if;
end $$;

comment on column cafes.match_exclude is
  'Task 71: null, not_a_cafe (never matched, never names a venue by handle) or generic_name (never names a venue by handle, never auto-matched).';
comment on column cafes.match_exclude_reason is
  'Task 71: why match_exclude is set; null when it is not.';
