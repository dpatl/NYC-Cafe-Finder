# Places build compared with live, 2026-12-30 (task 474)

**Result: criterion 2 is not met. Do not publish this build.** 372 live
reviews are not re-emitted, and publishing would add 7 cafes,
424 reviews and 12 links that live does not have.

Data: `places_build_compare_2026-12-30.json`. Build `f2d8c373-9fea-4641-8840-cdb62aa2e9ee`
(`places_build` on `main`, Actions run 52826805980).

**How it was made.** The CLI credential exists only in GitHub Actions, so the tables were read with
read-only selects, saved to local files and passed to `pipeline.places.compare.compare`, the same
function `python -m pipeline places-compare --json` runs. `reason` and `build_only` were added, the
field source items were cut to five, and phone and website values are shown as `(set)`.

## Totals

| | Live | Same or present in the build |
| --- | --- | --- |
| Cafes | 4,648 | 4,648 |
| Linked keys (same cafe id) | 5,703 | 5,703 |
| Reviews (same status) | 4,868 | 4,496 |
| Linked mentions | 1,067 | 1,067 |

Unnamed cafes: none. No difference in `chain`, `match_exclude` or `work_friendly` (not build-owned),
and none for cafe 3474's name (it has an override).

## Differences

| Kind | Cause | Count | Reason |
| --- | --- | --- | --- |
| `field_source_request` | the build's record carries another harvest request | 13,165 | dohmh_land recorded its own request (735) for the _cafes_raw extract; the live DOHMH field sources keep the seed request (113). Publishing never updates an existing field source, so live keeps 113. Not fixed. Five example items are kept here; the count is complete. |
| `missing_review` | the build has no such review | 372 | NOT ACCEPTABLE, open: the build re-matches every held Overture key against all pinned cafes, including the 2,439 the first load created itself; that load matched against the 2,209 DOHMH cafes (its 54-source second run against all). Needs the held keys as a build input. |
| `value` | phone: a value only in the build | 1 | Open, same cause as the missing reviews: the build links an Overture key that live holds for review to this cafe and takes this value from it. Goes away once held keys stay held. |
| `value` | website: a value only in the build | 3 | Open, same cause as the missing reviews: the build links an Overture key that live holds for review to this cafe and takes this value from it. Goes away once held keys stay held. |

Only in the build: cafes 6388762046571, 23330943591661, 97195592535958, 100213908954626, 202596700182229, 262418713664021, 262708737568013; 424 reviews; 12 keys
that live holds for review and the build links.

## Fixed

- `overture_places.harvest_request_id` was null on all 8,107 rows; the load
  `supabase/loads/2026-12-30_task474_overture_harvest_request.sql` set 114. No Overture request
  difference remains.
- Cafes 267 and 642 would have lost their website (their Overture record is `permanently_closed`);
  `supabase/loads/2026-12-30_task474_closed_record_websites.sql` added two `cafe_overrides` rows.

## What would close the rest

A replay of the first load in memory (`build_plan` over all Overture records against the DOHMH cafes,
then its 54 later sources against all cafes) gives 4,866 reviews, all of them live ones (2 live
reviews not reproduced). So the gap comes from which cafes a held key is matched against, which
depends on load history the landed rows and pins do not record. The fix is to keep held keys as
build input state, like pins: seed their pending reviews from live into a state table and have the
build emit them unchanged instead of matching those keys again. That needs a migration, a backfill
and a `build.py` change.
