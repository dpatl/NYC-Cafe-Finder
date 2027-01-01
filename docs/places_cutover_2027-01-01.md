# Places cut-over, 2027-01-01 (task 476)

**Result: the cut-over changed no live row.** Every cafe id, linked key, review, field source,
linked mention and hand-kept value in the snapshot is the same after the publish. The build equals
live, so `places_publish` had nothing to insert or update, and a second publish changed nothing
either. From now on `cafes`, `cafe_sources`, `cafe_field_sources` and `cafe_match_reviews` are
written only by `places_publish`, from the build made by `places_build`.

## What was run, in order

1. Pre-checks, all read-only: block 2 of `supabase/checks/places_state_backfill_live_check.sql`
   returned no rows (so there is no hand edit without an override). No cafe has two DOHMH links,
   and no `camis` is without its link. All 4,868 reviews are pending. Every unlinked key has a
   `cafe_match_holds` row, and the 4,868 held reviews equal the live ones. No cafe changed after
   the task 474 build, and no source was landed after 2026-12-30.
2. Migration `20270101231026_places_cutover_snapshot.sql` (five `places_cutover_*` tables), then
   the snapshot load `supabase/loads/2027-01-01_task476_cutover_snapshot.sql` in one transaction.
   The snapshot holds 4,648 cafes, 10,316 `cafe_sources` rows (5,703 linked), 4,868 reviews,
   30,508 field sources and 1,994 mentions (1,067 linked).
3. GitHub Actions dispatches of `pipeline.yml` on the branch `factory/task-476-places-cutover`:

| Step | `dry_run` | Actions run | Result |
| --- | --- | --- | --- |
| `places_build` | ticked | https://github.com/dpatl/NYC-Cafe-Finder/actions/runs/53214343710 | dry run, nothing written: cafes 4,648 (all existing ids, 0 new), links 5,703, unlinked 4,613, reviews 4,868, field sources 30,505, id collisions 0 |
| `places_build` | not ticked | https://github.com/dpatl/NYC-Cafe-Finder/actions/runs/53214490149 | build `12e768d1-08ba-425d-9376-2aa885001f36`, same counts, holds kept 4,613, ended 0 |
| `places_publish` | ticked | https://github.com/dpatl/NYC-Cafe-Finder/actions/runs/53214598808 | dry run, nothing written: all counts 0, id conflicts 0 |
| `places_publish` | not ticked | https://github.com/dpatl/NYC-Cafe-Finder/actions/runs/53214673573 | first publish: all counts 0 |
| `places_publish` | not ticked | https://github.com/dpatl/NYC-Cafe-Finder/actions/runs/53214730873 | second publish: all counts 0 |

Second publish, per table:

| Table | inserted | updated | deleted | id conflicts |
| --- | --- | --- | --- | --- |
| `cafes` | 0 | 0 | 0 | 0 |
| `cafe_sources` | 0 | 0 | 0 | 0 |
| `cafe_field_sources` | 0 | 0 | 0 | 0 |
| `cafe_match_reviews` | 0 | 0 | 0 | 0 |

## Snapshot compared with live after the publish

Both blocks of the read-only check `supabase/checks/places_cutover_compare_live_check.sql`, run
after the second publish.

| Measure | Snapshot | Same after the publish |
| --- | --- | --- |
| Cafe ids present | 4,648 | 4,648 |
| Linked keys on the same cafe id | 5,703 | 5,703 |
| Reviews present with the same status | 4,868 | 4,868 |
| Field sources present with the same `harvest_request_id` | 30,508 | 30,508 |
| Linked `cafe_mentions.cafe_id` unchanged | 1,067 | 1,067 |
| `name` (includes cafe 3474's repaired name) | 4,648 | 4,648 |
| `chain`, all cafes | 4,648 | 4,648 |
| `chain` set (1,338 cafes) | 1,338 | 1,338 |
| `match_exclude`, all cafes | 4,648 | 4,648 |
| `match_exclude` set (148 cafes) | 148 | 148 |
| `work_friendly`, all cafes | 4,648 | 4,648 |

Block 2, the list of differences, returned no rows: no missing cafe, relinked key, missing or
changed review, missing field source, changed field-source request, moved mention, or changed
value. So there is no `value` row to explain. The four live tables still hold 50,340 rows in
total, as before.

The build has 30,505 field sources against 30,508 live: the 3 it lacks (ids 1599 and 3781, the
websites of cafes 267 and 642, and 20712, cafe 3474's name, all on request 114) are the fields
pinned in `cafe_overrides`. `places_publish` never deletes, so live keeps those 3 rows.

The task 474 report lists one accepted difference between the build and live: 13,165 DOHMH field
sources, where the build carries request 735 and live keeps 113. It does not appear here, because
`places_publish` never updates an existing field source, so live keeps request 113.

## After the cut-over

- Sources land in their own tables (`dohmh_land`, `overture_refresh`, `osm_refresh`). Then
  `places_build` and then `places_publish` are run by hand from `pipeline.yml`, in that order, each
  with a `dry_run` dispatch first. Scheduling them belongs to opportunity 10.
- The `places_cutover_*` tables are kept as the record of this switch. Deleting them is out of
  scope.
