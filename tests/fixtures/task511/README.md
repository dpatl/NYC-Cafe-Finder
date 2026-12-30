# Live sample for the task 511 tests (held match reviews)

`held_reviews_live_2026-12-30.json`, read with read-only selects on 2026-12-30:

- `holds`: 251 of the 4,613 Overture keys with a pending review. `record` is
  `overture_places.raw` cut to the fields `from_overture` reads, `reviews` the key's rows in
  `cafe_match_reviews`. The odd ones: the keys with the most candidates (9, 8, 6), the longest
  and shortest names, 12 non-ASCII names, up to 12 keys for each review rule, closed places,
  the confidences nearest 0.70, places with no address or phone, repeated chain names; the
  rest are random (by md5 of the key).
- `cafes`: the 112 cafes those reviews name, with their live values.

Every phone number is replaced by an invented `212 555 xxxx` one (equal numbers stay equal) and
websites are removed. Business data only. Sources: Overture Maps Foundation, Places theme
(CDLA-Permissive-2.0) and NYC Open Data, DOHMH inspection results (Terms of Use).
