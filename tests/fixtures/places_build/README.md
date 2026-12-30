# Live sample for `tests/test_places_build.py` (task 468)

`live_sample.json`, read with read-only selects on 2026-12-30:

- `groups`: seven live cafes with their `cafe_sources` members: the cafe's values
  (`cafe`), its DOHMH record (`dohmh`, null for an Overture-only cafe) and its Overture
  records (`overture`, cut to the fields `from_overture` reads). Five of the nine cafes
  with three keys, Harlem Cafe (two members that disagree on website and address), and
  3474 (double-encoded source name, repaired by hand in `cafes`).
- `odd_dohmh`: unusual records of `_cafes_raw` (no coordinates, no ZIP, borough `0`,
  a New Jersey ZIP, non-ASCII, longest and shortest names) under invented `cafe_id`s.
  Placeholders (`0` borough, `0,0` coordinates) are already null.

Every phone number is replaced by an invented `212 555 01xx` one; equal numbers stay
equal. Sources: Overture Maps Foundation, Places theme (CDLA-Permissive-2.0) and NYC
Open Data, DOHMH inspection results (Terms of Use). Business data only.
