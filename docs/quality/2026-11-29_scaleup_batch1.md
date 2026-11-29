# Scale-up harvest, batch 1 gate (task 37, 2026-11-29)

Batch 1 added 33 documents: 11 Reddit threads, 17 Instagram reels and 5 blog
articles (document ids 172 to 204). The mentions were extracted by hand under
`docs/extraction_guide.md` (vocabulary v2), prepared with
`pipeline.extract.prepare --rows-per-statement 8 --extractor-version
agent-claude-opus-5-5-v2` and loaded.

**Headline:** attribute precision 38/40 = 95.0%. Auto-match precision 63/63 =
100%. Venue-only rows 65/66 pass the own-line check, and all 14 non-cafe venues
pass the non-cafe policy. 0 vocabulary violations and 0 non-verbatim quotes.
**Go** for batch 2.

## 1. What was loaded

| | rows |
|---|---|
| cafe_mentions rows | 230 (164 with attributes, 66 venue-only) |
| attributes | 525, 0 invalid |
| auto-matched / review / unmatched | 63 / 38 / 129 |
| documents marked processed | 33 (Instagram reels that name no venue are processed with no mentions) |

The match step used a 1662-row subset of `cafes` (every cafe whose name shares
a token with a raw name in the batch). `cafes` stayed at 4648 rows.

## 2. Database checks (all on the loaded rows)

- Fingerprint of document url, raw name, and each attribute's key, value and
  evidence: the database and the local mentions file both give
  `2076c6bbd4e0cf032a2d27502cb4f447` over 230 rows.
- Vocabulary: every non-superseded v2 attribute was checked against the v2 key
  list, enum values, list values, boolean, integer and `HH:MM` forms. 0
  violations in 617 attributes (the 525 new ones plus earlier v2 rows).
- Verbatim evidence: every attribute evidence and every top-level evidence of the
  230 new rows is a substring of its document body. 0 violations.
  (Three older rows fail the top-level check: ids 99, 164 and 178, from
  documents 18 and 88. They predate this task; see the follow-ups.)
- Every document 172 to 204 has `processed_at` set, every body matches its
  `content_hash`, and there are no duplicate URLs or Reddit post ids.

## 3. Attribute precision

40 attributes drawn at random (`setseed(0.37)`, `order by random() limit 40`)
from the 230 new rows. Each was judged against its quoted line and the line's
place in the document.

Correct: 38. Wrong: 2.

- id 413 French Workshop `seating = ample` from "It's large and the bathrooms are
  clean." A large room does not say how much seating there is.
- id 403 Hungry Ghost `seating = ample` from "Hungry Ghost off Metropolitan is also
  a larger location." Same reason.

Borderline but counted correct: Black Brick `wifi = unreliable` from "wifi doesn't
work" (the vocabulary has `none` for no wifi, and the comment describes wifi that
exists but fails); Frame `seating = ample` from "pretty good seating space".

Precision 38/40 = 95.0%, above the 90% bar.

## 4. Venue-only rows and the non-cafe policy

All 66 venue-only rows were read. 65 have a top-level evidence line that names the
venue itself (shared list lines such as "The Wormhole, Caffe Streets, ..." are the
listed venues' own line). One is questionable:

- id 383 "Sweet fire", from "there's a place that's plant based right across
  from us that people seem to like called Sweet fire!" The line does not say the
  place serves coffee or suits work, and the text does not say what kind of
  place it is.

Non-cafe venues (hotels, bars, a bank cafe, a museum cafe, a bookstore cafe, a
golf clubhouse, a library-named bar): 14 rows, all presented for coffee, work or
study in their own line. For example: Hoxton Hotel ("people working from the
lobby area"), West light hotel ("free coworking space"), KGB Bar ("I've laptopped
at KGB Bar"), Soft Bar ("a great place to get work done during the day"), The Bar
Room At The Beekman ("serves coffee, has wifi"). Venues named only beside them
without such a line (Lincoln Center library, David Rubenstein Atrium, David
Geffen Hall, Lobby Bar at the Mark) were left out.

## 5. Auto-match precision

All 63 auto-matched rows were checked against the matched cafe's name and
address.

- 46 `address_match` rows: the address in the text equals the cafe's address
  in every case (for example 228 E 80th St / 228 EAST 80 STREET).
- 14 `name_in_neighborhood` rows and 3 `street_match` rows: the name and the
  neighborhood or street agree (for example Red Pipe Café in Forest Hills to RED
  PIPES CAFE, 71-60 Austin Street).

Precision 63/63 = 100%, above the 95% bar.

One location-hint note: Barnes & Noble Cafe (id 475) carries the Upper East Side
hint from the article's title, but its address is 555 5th Ave in Midtown. The
match is correct because it rests on the address.

## 6. Decision

Every bar holds: attribute precision 95.0% (bar 90%), auto-match precision 100%
(bar 95%), 0 vocabulary and 0 verbatim violations. Batch 2 may proceed.

## 7. Batch 2 (after the gate)

Batch 2 added 5 blog articles (documents 206 to 210) and 57 mentions (54 with
attributes, 3 venue-only, 165 attributes, 0 invalid). The same database checks
pass: fingerprint `98648f5f5796e506995a30c21a25c43f` over 57 rows in both the
database and the local file, 0 vocabulary violations (782 non-superseded v2
attributes in all) and 0 non-verbatim quotes. All 19 auto-matches were checked
against the matched cafe: 15 by an exact address, 1 by street (Molasses Books, Hart
Street) and 3 by name in the stated neighborhood (Amano Cafe, Telegraphe Cafe, Black
Cat LES), 19/19 correct.
