# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-30, about 07:10 UTC. Since the last report (about 06:15 UTC): one
small task merged (the blog converter now removes more author names from guide
pages), four proposals were scored (one accepted, three rejected), and **no
approved task is left to build.** The product data did not change. The front end
is a separate factory project, `nyc-cafe-web`, with its own report in
`factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**This project is the data pipeline; it has no user-facing app of its own.**
The viewer and map are built by `nyc-cafe-web`.

**The public database keys could not write to the existing tables and views at
the last check** (not re-tested this run). Two smaller gaps remain (items 12 and
14 below).

| What | Now |
| --- | --- |
| Cafes | 4,648 |
| Content creators tracked | 150 (35 added after the first 20 have 3+ documents) |
| Creator candidates stored | 622 |
| Documents | 435 (277 linked to their creator; 48 are blog pages) |
| Mentions in use (one post about one cafe, with the quote) | 1,930 (1,054 linked) |
| Mentions waiting for review (goal: 25% or less) | 1,390 (72.0%) |
| Cafes with a linked mention | 559 (369 with a confirmed one) |
| Cafes with a creator's linked mention | 103 (51 rest only on unconfirmed links) |
| Cafe profiles (one summary per cafe) | 531; 28 cafes with a mention have none |
| Cafes with opening hours / from OpenStreetMap | 0 / 0 |

Carried from the last report, not re-counted (nothing was loaded since):
independent cafes with a linked mention 485 of 3,156 (goal of 21: 1,500), cafes
with two or more source types 141 (goal 600), cafes with a laptop or wifi fact
213 (goal 1,000).

- "Linked" includes suggestions that nobody has confirmed. "Waiting for review"
  means the factory is not sure the mention points to the right cafe.
- Match accuracy on the hand-labelled set: 108 of 109 automatic links are right
  (measured earlier).

## 2. Needs the owner

No task is blocked and none is approved, so the next pass has nothing to build
until you answer items 1 or 2, or approve a draft. Numbers in brackets are task
or opportunity ids.

### New from this pass

1. **Which `@handles` may stay readable in blog text? (441)** Today all are
   replaced, and some are cut in half. Recommended: keep a handle only when it
   names a known cafe of two or more words ("@x_coffee" for "X Coffee"). Other
   choices: also one-word cafe names (a person's username could slip through),
   or keep every handle (not possible without changing existing tests, which the
   goal forbids). Reply "441: option A and approve" (or B).
2. **One goal of opportunity 60 cannot be met as written (442).** It asks the
   next guide harvest (130 or 131) to count pages skipped for author names, but
   both have finished. Recommended: count from their saved records (and 129's)
   and require the count in later harvests. Reply "442: count from the records,
   approve 442" or "keep 60 open until another harvest". 442 also needs 441.
3. **Two questions on the places rebuild (152, accepted).** (a) Do you want a
   Google Places source? Your request named one, but none exists, so none is
   assumed. (b) The work-friendly flag on cafes is also read and rewritten in a
   loop. Should a follow-up in both projects remove it? Reply with both answers,
   then "plan 152".
4. **Rejected ideas that asked you something.** Reply only if you disagree or
   have an answer.
   - 143 (count creators by cafe-naming documents): only 9 of the 35 new
     creators with 3+ documents have 3+ that name a linked cafe. Should drafts
     417 and 436 be merged and approved before the next creator harvest?
   - 147 (sturdier test for adding creators): is another creator search planned?
     If so, should 428 be approved first? Until then captions are read by hand.
   - 153 (review queue for creator mentions, same as 9): may an agent confirm a
     link from evidence, and how should it be marked? Should those 68 mentions
     be cleared now, or wait for 9?

### Still open from earlier

5. **Decide whether YouTube search may be used.** YouTube's `robots.txt` (its
   rules for automated visitors) disallows `/results`, the search page the
   factory reads; task 377 ran 20 searches there. Reply "YouTube search is fine"
   or "stop using YouTube search".
6. **The 95 new creators are permanent** (creators are never deleted); you have
   not read their captions. Reply "spot-check creators: fine" or name any that
   do not belong.
7. **Approve or drop task 428** (keep business and media accounts out of creator
   lists). Reply "approve 428" or "drop 428".
8. **Load OpenStreetMap (13).** Run workflow `pipeline.yml` with step
   `osm_refresh`, reply "I ran osm_refresh" or "close 13".
9. **Rebuild the cafe profiles** (28 cafes lack one): run `pipeline.yml` with
   step `profiles_refresh`, reply "I ran profiles_refresh".
10. **Do chain brand images count as a location's photo** (90)? Reply "chain
    images count" or "they don't".
11. **Run profile rebuilds daily?** Reply "add profiles_refresh to the daily run"
    or "keep it manual".
12. **Task 331: stop new database functions being callable with the public
    keys.** You need to watch the database change prompt. Reply "approve 331, I
    am here". The build must test that it also removes the built-in right for
    everyone.
13. **Should pages that are only a table of hours count** toward the main goal
    (21)? Reply "count them" or "don't count hours tables".
14. **Supabase's own default permissions** still give both public roles full
    rights on things its admin role creates. The factory cannot change this. Ask
    Supabase support, or reply "accept the risk".
15. **Prices for newer model versions** are missing from `factory/config.json`
    (this pass ran `claude-opus-5-6` and `claude-sonnet-5-6`, priced as 5-5).
    Reply "price them the same" or give the rates.
16. **More data per cafe (123)** needs a Firecrawl credit budget and an
    acceptable review source (no paid keys). Reply with both, or leave it.
17. Optional: task 131's 108 mentions carry the wrong model label. Reply
    "relabel" or ignore.
18. **Delete eleven merged branches on GitHub** (the factory is not permitted
    to): `factory/task-` branches for tasks 372 to 379, 398, 399 and 440.

### Money and review

19. **Opportunity 15 (match measurement) is over budget:** $20.21 of $15 (list
    price, not a bill), 2 of 6 tasks done. Reply "raise 15 to $30 and approve
    118, 120, 121", "close 15" or "re-plan 15".
20. **Spot-check 20 match labels** (all 20 are still blank). Fill the last column
    of `docs/quality/2026-12-08_match_labels_spotcheck.md` with `y` or `n`.
    Reply "spot-check: all agree" or "disagree on <ids>".

### Draft tasks waiting for approval or triage (39, grouped by opportunity)

Reply "approve <ids>" or "drop <ids>". Tasks 441, 442, 428 and 331 are above.

- **60 blog cleanup, new follow-ups** (none is a failure of task 440): 443 a
  place name stuck to a date is taken for an author and blanked across the page;
  444 a cafe that signs its own page can lose its pick; 445 some author and
  photo-credit forms are still kept, or cut too much.
- **129 creator discovery (closed; optional):** 434 make saved load files
  replayable on an empty database; 435 record every Monid (free TikTok data
  service) request; 436 skip off-topic videos; 417 pick only videos about a
  place (overlaps 436); 418 **your call on three near matches** (is "Spongy's
  Cafe" SPONGIES CAFE at 121 Baxter St, is "Zoe's Cafe" Zoie's Cafe, is Buunni
  at Haven Plaza a new branch); 390 one stored form for creator handles (needs
  you to watch the database change); 391, 393, 400, 404, 405 smaller safety and
  search fixes.
- **52:** 273, 274. Suggested: "drop 273, approve 274".
- **15 (over budget):** 118, 119 (**changes live rows**), 120, 121.
- **21** (task cap 15, so not all six fit): 244 (changes live rows), 245, 246,
  247, 269, 270.
- **59:** 248, 249, 250, 251 (may change 186 live rows; do not re-load the pilot
  files until then).
- **6 and 20:** 228, 232, 235, 233, 82.

### Accepted ideas with no full plan yet

Reply "plan <number>". No reply means they wait.

- **Next by rank:** 95 test that access rules stay in place, 134 real Google
  Maps address for reviews, 90 hours and a photo per cafe.
- **Also waiting:** 50 web CI job, 91 "hard to get a seat", 131 useful "what to
  order" items, 5 matching and new cafes, 79 load saved pages with a command, 19,
  29, 9 review queue, 32, 70, 26, 152 places rebuild (item 3), 10, 27, 4, 7, 2,
  3, and 123 (item 16).
- **Rejected, may be reopened:** 135, videos for creators found on YouTube. It
  still needs about 20 paid credits or a permitted free source. Reply "reopen
  135 with 20 credits" or leave it.

### Waiting in your other projects

- **Front end (`nyc-cafe-web`):** 91 draft tasks, 1 in review, 48 marked failed.
- **Lineage explorer (`dev-tools`):** 33 draft, 7 approved, 1 blocked, 2 marked
  failed.

## 3. Recent changes (newest first)

### Task 440, cleaner blog text ([PR #255](https://github.com/dpatl/NYC-Cafe-Finder/pull/255))

- **What changed.** When a guide page is converted to text, author names stuck
  to a date or to "by", "Photo: name" credits after a caption, and the author's
  biography are now removed.
- **Why.** Opportunity 60: an earlier pilot (task 134) had to skip 2 of 3 found
  pages because names were left in, so paid scraping bought less evidence.
- **How it was tested.** 108 new tests, 78 of which fail with the old code; two
  trimmed copies of the skipped pages with invented names; a check that real
  cafe names survive (212 names). 6,190 tests pass (590 database tests skipped).
  One review round, passed: none of the 48 stored blog pages would lose text.
  2 Firecrawl credits.
- **Effect on data.** None. The two skipped pages are not loaded yet (442).
- **Known gaps.** 443, 444, 445. `factory/CODEBASE.md` still says these forms are
  kept until 442 updates it.

Also merged: a refresh of the code map `factory/CODEBASE.md`
([PR #254](https://github.com/dpatl/NYC-Cafe-Finder/pull/254)). It is 1,569
lines against a limit of 200 and needs condensing; no task exists for that yet.

## 4. Up next

**There is no approved task to build.**

1. **441, whole handles** (after your answer). Matters because a brand name is
   sometimes cut in half. Tests: a known cafe's handle stays whole, every other handle
   is replaced whole, old tests unchanged.
2. **442, load the two skipped pages** (after 441 and your answer). Tests: blog
   documents go from 48 to 50, nothing existing changes, a second load adds
   nothing, and a reviewer reads both pages for names.

The main goal (21) still needs 1,015 more independent cafes with a linked
mention (from the last count).

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured.

| Run since the last report | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Score 4 proposals | 5 min | 412,575 | $2.31 |
| Plan 60 and refresh the code map | 10 min | 271,020 | $1.19 |
| Build task 440 | 30 min | 339,745 | $1.62 |
| Previous report | 6 min | 149,404 | $0.42 |

2 Firecrawl credits (task 440); no Monid calls.

All runs of this project to date, this report not included: **63,658,889 tokens,
$350.27**. One early run also recorded 18,311,206 tokens ($102.44) on its
top-level entry; that is not in the total.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 60 Blog cleanup | $3.20 | $25 | 1 of 6 |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $26.73 | $40 | 10 of 16 |
| 129 Creator discovery (closed) | $20.53 | $40 | 10 of 22 (the rest are optional) |
