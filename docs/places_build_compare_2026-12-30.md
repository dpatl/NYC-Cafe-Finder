# Places build compared with live, 2026-12-30 (task 474)

**Result: the build has every live cafe, linked key, review and linked mention, and nothing
extra.** No value of a build-owned `cafes` column differs. The one difference group left is
accepted.

Data: `places_build_compare_2026-12-30.json`. Build `9f33a018-7a77-42e9-b850-6c9a41663022`
(`places_build` on `main` at `001d8a1`, Actions run 52865567556), made after `cafe_match_holds`
was seeded (4,613 keys, 4,868 reviews). The run reported holds kept 4,613 and ended none.

**How it was made.** The CLI credential exists only in GitHub Actions, so the tables were read with
read-only selects, saved to local files and passed to `pipeline.places.compare.compare`, the same
function `python -m pipeline places-compare --json` runs. `reason` and `not_compared_by_tool` were
added and the field source items were cut to five.

## Totals

| | Live | Same or present in the build |
| --- | --- | --- |
| Cafes | 4,648 | 4,648 |
| Linked keys (same cafe id) | 5,703 | 5,703 |
| Reviews (present, same status `pending`) | 4,868 | 4,868 |
| Linked mentions | 1,067 | 1,067 |

Only in the build: 0 cafes (`extra_cafe`), 0 links (`extra_link`), 0 reviews (`extra_review`).
Unnamed cafes: none. No difference in `chain`, `match_exclude` or `work_friendly` (not
build-owned), and none for cafe 3474's name or the websites of cafes 267 and 642.

## Differences

| Kind | Cause | Count | Reason |
| --- | --- | --- | --- |
| `field_source_request` | the build's record carries another harvest request | 13,165 | DOHMH only. `dohmh_land` recorded its own request (735) for the `_cafes_raw` extract; the live field sources keep the seed request (113). Publishing never updates an existing field source, so live keeps 113. Accepted. |

## Field sources the tool does not compare

The tool compares only the harvest request of a field source. These were counted with separate
read-only queries. Publishing only adds field sources, so none of them would change live.

| What | Count | Reason |
| --- | --- | --- |
| Rows only the build has | 0 | None (53 in the first attempt's build). |
| Rows only live has | 3 | Cafe 267 website, cafe 642 website and cafe 3474 name now come from `cafe_overrides`, so the build emits no Overture field source for them. |
| `value` text of latitude and longitude | 4,321 | The same Overture coordinate written with other digits, at most 5e-14 degrees apart; the build's value equals `cafes`. |
| `source_record_id` | 5 | Cafe 3897 has two linked Overture records and the build credits the other one. |
| `notes` and `fetched_at` | 30,505 | The build leaves them empty; live keeps what the earlier loads wrote. |
