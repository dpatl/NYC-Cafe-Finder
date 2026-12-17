# Cafe-first pilot (task 134, opportunity 21, 2026-12-17)

Question: does searching for one uncovered cafe at a time, by name, find third-party
text about it cheaply enough to scale? Method and rules are in task 134; the load
manifest is `supabase/loads/2026-12-17_task134_cafe_first_pilot_manifest.json`.

## Result in one line

25 cafes searched, 3 third-party pages found, 1 page loaded, 1 searched cafe now
linked (a review suggestion, not a confirmed match), 35 Firecrawl credits:
**35 credits per newly linked cafe, 2.86 `c1` per 100 credits. Recommendation: drop.**

## How the 25 were chosen

From `docs/harvest/2026-12_coverage_worklist.json`: the five areas with the most
uncovered cafes (Manhattan 10003: 109, 10012: 95, 10019: 86, 10013: 83, 10001: 83),
and in each the five uncovered cafes with the lowest ids whose name has two or more
words. All 25 were re-checked on 2026-12-17: no active linked mention, not a chain,
not flagged. One `firecrawl_search` each (`lane: instant`, five results): the name
in quotes, the area's first neighbourhood name in the worklist, and "NYC".

## The 25 cafes

| Cafe id | Name | Area | Result | Page found | Document |
| --- | --- | --- | --- | --- | --- |
| 109 | ASTOR PLATE CAFE | Manhattan 10003 | miss | no web results | |
| 122 | AZIZA'S CAFE & LOUNGE | Manhattan 10003 | miss | no web results | |
| 260 | BLUE STRIPES | Manhattan 10003 | miss | only social, aggregator, own site, booking | |
| 353 | CAFE FRED | Manhattan 10003 | miss | local news article, skipped (see below) | |
| 369 | CAFE LA FE | Manhattan 10003 | miss | own sites, Yelp, Instagram, a Reddit thread | |
| 19 | 7 SPRING | Manhattan 10012 | miss | one TikTok video | |
| 47 | A-FRAME CAFE (ARC'TERYX) | Manhattan 10012 | miss | no web results | |
| 52 | ALDEN'S COFFEE | Manhattan 10012 | miss | no web results | |
| 77 | ANSA COFFEE | Manhattan 10012 | miss | own site, Instagram, Yelp, a directory listing | |
| 80 | A-OK CAFE BY ARITZIA | Manhattan 10012 | miss | one Instagram post | |
| 46 | AFFICIONADO COFFEE ROASTERS | Manhattan 10019 | **hit** | neighbourhood feature article (hotel blog) | 282 |
| 263 | BNP PARIBAS COFFEE BAR | Manhattan 10019 | miss | inspection-grade and directory listings | |
| 323 | CAFE 424 | Manhattan 10019 | miss | local news article, skipped (see below) | |
| 385 | CAFE @ THE TERRACE | Manhattan 10019 | miss | no web results | |
| 605 | DEUTSCHE BANK TRADER CAFE | Manhattan 10019 | miss | inspection-grade and directory listings | |
| 56 | ALIMAMA TEA CAFE | Manhattan 10013 | miss | no web results | |
| 96 | ARTBEAN COFFEE ROASTERS | Manhattan 10013 | miss | one delivery listing | |
| 111 | AT 43 BAYARD | Manhattan 10013 | miss | no web results | |
| 331 | CAFE ATELIER | Manhattan 10013 | miss | Instagram and Facebook | |
| 394 | CAFFE BENE | Manhattan 10013 | miss | Facebook, Yelp, delivery, Tripadvisor | |
| 62 | AMAZON CAFETERIA | Manhattan 10001 | miss | no web results | |
| 68 | A'MORE CAFFE | Manhattan 10001 | miss | one Instagram reel | |
| 112 | AT THE VENUE | Manhattan 10001 | miss | event-venue listings, nothing on the cafe | |
| 117 | AURA D'OR | Manhattan 10001 | miss | no web results | |
| 130 | BAR TORINO | Manhattan 10001 | miss | two menu listings | |

Document 282's `harvest_request_id` is 136, a `harvest_requests` row with
`factory_task_id` 134 and `factory_run_id` 945.

Two of the three pages found were scraped and then skipped, so they count as misses:

- Cafe Fred (ilovetheupperwestside.com): `pipeline.harvest.blog` keeps the author's
  byline because the page glues it to the date and category on one line. The article
  is also about the Strand's Upper West Side branch (2020 Broadway), not cafe 353 at
  828 Broadway.
- Cafe 424 (w42st.com): the converter keeps the byline (glued to "by"), an inline
  "Photo: <name>" credit and the author bio. The article calls Cafe 424 a Jamaican
  eatery with no word on working, so under the restaurant rule it would give no
  mention anyway.

## Numbers

| Measure | Value |
| --- | --- |
| Cafes searched | 25 |
| Searches with any web result | 16 |
| Third-party pages found | 3 (12%) |
| Pages loaded | 1 (document 282) |
| Searched cafes now with an active linked mention (checked by query) | 1 (cafe 46, `needs_review`, rule `review_ambiguous`) |
| Other cafes newly linked from the same pages | 0 (the page's other cafe, Hell's Kitchen Neighborhood Café, matched no `cafes` row) |
| New mentions | 2, both venue-only, both `needs_review` (100%) |
| Credits used | 35 of the 80 cap: 25 searches for 32 credits (9 with no results were billed 0), 3 scrapes for 3 |
| Credits per newly linked cafe | 35 |
| `c1` gain per 100 credits | 2.86 |

Criteria query (`docs/harvest/coverage_queries.sql`, query 1), read just before the
first load and after the last:

| | c1 independent linked | c2 two source types | c3 laptop or wifi | c4 needs review | c4 active |
| --- | --- | --- | --- | --- | --- |
| Before | 156 | 27 | 99 | 415 | 541 |
| After | 157 | 27 | 99 | 417 | 543 |
| Gain | +1 | 0 | 0 | +2 | +2 |

For comparison: no guide (task 129) or Reddit (task 132) manifest of this batch exists
yet. The plan expected about 12 cafes per 100 credits for cafe-first and 90 or more
for guides. This run reached 2.86, a quarter of its own expectation.

## Recommendation: drop

Cafe-first does not pay. Most uncovered cafes in these areas have no third-party text
at all: 9 of 25 searches came back empty, and 13 of the other 16 found only the cafe's
own site, social posts, aggregators or listings. The few articles that exist are
opening notices about one venue, so they link one cafe at best, never a list of them.
Even with a converter that could take both skipped pages, the pilot would have linked
at most one more cafe: the Cafe Fred page is about a different branch, and Cafe 424
fails the restaurant rule. Spend opportunity 21's credits on guides and Reddit threads,
which cover many venues per page.
