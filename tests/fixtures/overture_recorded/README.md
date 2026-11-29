# Recorded Overture refresh input (task 43)

Offline fixtures for `tests/refresh_harness.py`, a small realistic slice of the East
Village, Manhattan (about lat 40.7200 to 40.7320, lon -73.9950 to -73.9801).

| File | Contents | Source | Licence |
| --- | --- | --- | --- |
| `places.json` | 346 Overture place records in the shape `pipeline.places.overture_parquet.query_places` yields (id, names, confidence, operating status, categories/taxonomy, addresses, phones, websites, brand, coordinates) | Overture Maps Foundation, Places theme, release 2026-11-18.0, read with DuckDB over the area above | [CDLA-Permissive-2.0](https://cdla.dev/permissive-2-0/); attribution: Overture Maps Foundation |
| `existing_cafes.json` | 38 rows `[id, name, address, phone, latitude, longitude]` of the `cafes` table in the same area | NYC Department of Health and Mental Hygiene (DOHMH) restaurant inspection results (Coffee/Tea), [NYC Open Data](https://opendata.cityofnewyork.us/) | NYC Open Data [Terms of Use](https://opendata.cityofnewyork.us/overview/#termsofuse) |

The records hold only business data: names, street addresses, business phone
numbers and websites of places. No personal data, no usernames, no reviews.

The harness rebuilds full `cafes` rows from `existing_cafes.json`
(`recorded_cafe_rows`); tests refer to cafes by those ids. Do not
edit the files by hand: tests (such as `RELINK_SEED` in the harness) depend on
specific recorded keys and on how the current matcher plans this input. If you
re-record, re-check those keys and keep the same shape.
