# Scale-up harvest, batch 1 gate (task 37, 2026-11-29)

Batch 1 added 33 documents: 11 Reddit threads, 17 Instagram reels and 5 blog
articles (document ids 172 to 204). The mentions were extracted by hand under
`docs/extraction_guide.md` (vocabulary v2), prepared with
`pipeline.extract.prepare --rows-per-statement 8 --extractor-version
agent-claude-opus-5-5-v2` and loaded.

**Shortfall history.** Acceptance criterion 1 asks for Reddit documents to grow by
at least 20. The first hand-back (head `ad67cf9`) grew Reddit by only 11 (10 to 21)
and wrongly reported every count as met, having read the criterion as a total of 20.
Review sent it back; batch 3 (section 8) added 9 more threads, so Reddit grew by 20
(10 to 30). Instagram grew by 17 and blogs by 10.

**Criterion 2 wording.** Criterion 2 says "non-superseded v1 mentions increase". The
task spec and `docs/extraction_guide.md` require vocabulary v2, so every row this task
added is a v2 row (`extractor_version` `agent-claude-opus-5-5-v2`, `vocab_version`
`v2`); no v1 rows were added. The criterion is read as "non-superseded mentions
increase", which they do (151 to 510), with 0 vocabulary and 0 verbatim violations.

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

## 8. Batch 3 (Reddit, after review)

Batch 3 added 9 Reddit threads (documents 211 to 219) from 3 more
`reddit/search-posts` queries and 10 `reddit/post-comments` fetches. A tenth thread
(173wbrz) was held back because a comment self-promotes a newsletter with its
Instagram and Substack account handle. 181 author fields from the raw threads were
checked against the bodies: 0 appear. 72 mentions were loaded (50 with attributes,
22 venue-only, 93 attributes, 0 invalid). Database and local fingerprints agree
(`17b68dca6841f2225168b459f9c7362b`, 72 rows), with 0 vocabulary violations (875
non-superseded v2 attributes in all), 0 non-verbatim quotes, no duplicate URLs or
post ids, and every document processed and hash-checked. Re-running prepare gave
byte-identical documents and mentions SQL, and re-running a mentions statement left
the counts at 165 documents and 558 mentions.

All 11 auto-matches were checked: Black Brick, SEY, Here BK, Red Rover, Elm Roastery,
Vineapple, DTUT and Stella & Fly by name in the stated neighborhood, and Brooklyn
Perk (Parkside Ave), Sit and Wonder (Washington Ave) and Ringolevio (Humboldt St) by
street, 11/11 correct. Non-cafe venues were kept only where their own comment
presents them for work or coffee (for example Gold Star Beer Counter "Lots of people
with laptops inside until 6pm", Lions Head Tavern "i regularly sit with my computer
and a beer"); bare bar names (Sycamore, Crystal Lake, Hide and seek, horus) were
skipped.

## 9. Blog converter fix (review)

Review found two rules in `pipeline/harvest/blog.py` that could cut whole articles:
a bare "Comments" line anywhere after line 1, and "about the author" in prose. A bare
"Comments" line now cuts only as a heading, and the author cue needs a heading or
link line. Captions keep their cafe facts when a "Photo by" credit is cut, one-word
"X, Editor" lines and "Contact <cafe>." are kept, and author slugs or bylines that
name a known cafe are not scrubbed (commit `e23ead7`, with tests). The 10 stored
blog articles were re-scraped: the old and the fixed converter give the same body
for each, and all 10 match the stored `content_hash`, so no stored body changes.

## 10. Social URL scrub (re-review)

Re-review found a TikTok video url (`tiktok.com/@[user]/video/<id>`) left in a comment
in document 217. `pipeline.harvest.privacy.scrub_social_urls`, now run on all Reddit
text, cuts TikTok, Instagram, X/Twitter, YouTube, Linktree, Facebook and Threads urls
with a path, and any `<name>.substack.com` url, to the bare domain; other sites, Google
Maps and reddit.com links are kept. Applied to the 30 stored Reddit bodies, it changes
only two:

| Document | Thread | Line | Old content_hash | New content_hash |
|---|---|---|---|---|
| 194 | 1o9zpqe | an `instagram.com/<profile>` url | `23117704c708a6d2d7f2285ceda56f1cf2145e07e19ed816b060abdeb9561b76` | `695697bef34f22745f0f22d54432780760275acc0241e4eb1932bb7182fc5f0a` |
| 217 | 1vhm333 | the TikTok video url after "Great views, too:" | `49bb6a888f21f6fe4d6a0741b4059aaac15d7168f5bc1a7674d043be2b38fa4d` | `7dec14c7b0fe959bf29ff279540f4e5b633adaa41320823c8fb6e3765fe4fe22` |

Both threads were re-fetched and re-prepared with `pipeline.harvest.prepare`, and the
upsert replaced the bodies through the content-hash path (`comments_kept` unchanged,
24 and 14). The new bodies differ from the old ones only in that one line. No mention
row on either document quotes the changed line; all 12 + 3 mention rows stay verbatim,
so `processed_at` was set again without re-extraction. 28 author names from the
re-fetched threads were checked against the new bodies: 0 appear.
