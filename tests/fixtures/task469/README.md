# Live sample for `tests/test_task469_places_build_step.py`

Read with read-only selects on 2026-12-30.

- `dohmh_live_2026-12-30.json`: 183 of the 2,209 records of `_cafes_raw`, as delivered
  (`raw`), each with the values its live `cafes` row has (`live`, in the order of
  `live_columns`). About 130 are random (ordered by md5 of `camis`); the rest are the odd
  ones: every record with no coordinates or with `"0"` ones, with borough `"0"`, with no
  building or with a non-ASCII name, about 15 of those with runs of spaces in the street,
  the two with runs of spaces in the name, and the longest and shortest names.
- `overture_odd_live_2026-12-30.json`: seven `cafe_sources.raw` records (longest, shortest,
  non-ASCII names) with their live `cafe_id` (null: unlinked).

Every DOHMH phone is replaced by an invented `212 555 0xxx` one; Overture phones and
websites are removed. Business data only. Sources: NYC Open Data, DOHMH inspection results
(Terms of Use) and Overture Maps Foundation, Places theme (CDLA-Permissive-2.0).
