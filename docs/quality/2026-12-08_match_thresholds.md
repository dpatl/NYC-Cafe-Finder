# Matcher thresholds measured on labelled pairs (task 117, 2026-12-08)

Opportunity 15 asks for every matcher rule to be measured against hand-labelled
pairs and for the thresholds to be set from the numbers. This is that measurement:
223 mention pairs and 140 Overture place pairs, sampled with seed 15, labelled from
the evidence and run through `python -m pipeline.matching.evaluate report`.

**Headline** (updated 2026-12-28 after task 186). The mention matcher links 112 of
the 223 sampled mentions without review; 108 of the 109 that could be judged are the
right cafe (precision 0.991, 95% Wilson lower bound 0.950, which is 0.9499 rounded);
on the `holdout` half it is 55 of 56 (0.982, lower bound 0.906). At task 117 these
were 107 of 108 (0.949) and 54 of 55 (0.904). The precision is at the 0.95 floor
target, so **no constant moves**. The Overture matcher accepts
30 one-token pairs of the set and 1 is wrong (false-accept rate
0.033, not above 0.05), so `cafe_match.py` is unchanged too.

## 1. Measured lines

Exactly as `report` prints them on the committed files
(`tests/test_task117_match_labels.py` compares these lines with a fresh run).
Task 186 (2026-12-28) added neighbourhoods: m176 moved from a suggestion to a correct
auto-accept, so the two Wilson bounds below are now 0.950 (was 0.949) and 0.906 (was
0.904). The other numbers in this document are the 2026-12-08 run.

```
mentions.auto_accept.precision = 0.991
mentions.auto_accept.precision_wilson_lower = 0.950
mentions.auto_accept.holdout.precision = 0.982
mentions.auto_accept.holdout.precision_wilson_lower = 0.906
places.one_token.false_accept_rate = 0.033
places.multi_token.false_accept_rate = 0.000
mention_match.AUTO_MATCH_NAME_SCORE = 92  kept
mention_match.SUGGEST_NAME_SCORE = 85  kept
cafe_match.ACCEPT_NAME_SCORE = 90  kept
cafe_match.ACCEPT_NAME_DISTANCE_M = 75  kept
cafe_match.ACCEPT_PHONE_NAME_SCORE = 70  kept
cafe_match.ACCEPT_PHONE_DISTANCE_M = 150  kept
cafe_match.ACCEPT_ADDRESS_NAME_SCORE = 80  kept
cafe_match.ACCEPT_ADDRESS_DISTANCE_M = 100  kept
```

Counts behind them: auto-accept 107 correct, 1 wrong, 3 not judged (the pair is
`unsure`); `tune` 53 correct and 0 wrong, `holdout` 54 correct and 1 wrong.
Place accepts: one-token 30 with 1 false, multi-token 1 with 0 false.

## 2. What was labelled

- **Exports** (read-only selects, the four queries in the docstring of
  `pipeline/matching/evaluate.py`, 2026-12-08): 541 active `cafe_mentions` rows with
  their document url; 1,339 Overture `cafe_match_reviews` rows that have a candidate,
  joined to `cafe_sources` (all `pending`); 1,048 accepted Overture merges; the whole
  `cafes` table, 4,648 rows, md5 `1a5b0a2e8fb6f99af0f963935d5b047c`, committed as
  `tests/fixtures/match_labels/cafes_snapshot.json`.
- **Mention pairs** (`mention_pairs.json`): `sample-mentions --seed 15`. The spec
  quota (auto=110, review_suggested=60, review_candidate=40) gave 210 pairs; after
  labelling, 12 of them were `unsure`, which left 198 decided. The quota was raised to
  auto=116, review_suggested=68, review_candidate=44: the sampler returns the same 210
  pairs plus 13 more (auto has only 111 pairs after de-duplication, so it gave 1).
  223 pairs, 209 decided, 14 `unsure` (6.3%).
- **Place pairs** (`place_pairs.json`): `sample-places --seed 15`, review=110,
  accepted=30, one-token minimum 30 each: the spec's 100 review pairs plus a top-up
  of 10, because 4 review pairs are `unsure`. 140 pairs, 136 decided: 106 review
  (58 one-token) and 30 accepted (all one-token).
- **Labels.** `same` = the mention means this cafe row (for a place pair: the place
  record and the cafe row are one shop at one location); `different` = another
  business, or another branch of the brand; `unsure` = the evidence cannot decide
  (most often a brand with several branches and no street or area in the text).
  Each `label_evidence` names the text, address, phone, website or distance that
  decided the pair, or a web page. The stored rule and score were not used.
  Labeller: `agent-claude-fable-5-2`. Eight web searches (16 Firecrawl credits)
  checked branch addresses; the pairs they decided cite the page in
  `label_evidence`.
- **Templated evidence.** Many `label_evidence` strings are a fixed sentence
  pattern filled from the pair's own fields, not a sentence written from a fresh read
  of the document. Mention pairs: 97 of the 223 are one of three patterns (69
  "Document gives ...: the same street address.", 16 "Post places ... in ..., in that
  neighbourhood.", 12 "Post puts ... on ..."). Place pairs: 102 of the 140 are one of
  three patterns (55 '"..." at ... and the row "..." at ...: same name and street
  address, ...', 34 "Two businesses at one address: ...", 13 "Same brand, another
  branch: ..."). The facts in these strings are true of the pair's fields, but each
  such label rests on comparing those fields, not on reading the source again. The
  other 126 mention strings and 38 place strings were written pair by pair.

## 3. Mention matcher

```
mentions by rule (223 mentions, 190 with a same pair)
                          n  correct  wrong  unlabelled  no_cafe  precision  recall
address_match            62       62      0           0        0      1.000   0.326
name_in_neighborhood     49       45      1           3        0      0.978   0.237
review_address_conflict   2        0      0           0        2          -   0.000
review_ambiguous         21       11      0           1        9      1.000   0.058
review_borough_only      23       12      0           1       10      1.000   0.063
review_chain             23       12      1           0       10      0.923   0.063
review_descriptive_name   3        3      0           0        0      1.000   0.016
review_generic_name       1        0      0           0        1          -   0.000
review_no_candidates      2        0      0           0        2          -   0.000
review_no_hint           23       12      0           1       10      1.000   0.063
review_other_branch       2        2      0           0        0      1.000   0.011
review_street_conflict    2        2      0           0        0      1.000   0.011
street_match             10       10      0           0        0      1.000   0.053

mention totals
                         n  correct  wrong  unlabelled  no_cafe  precision  recall  precision_wilson_lower
auto_accept            111      107      1           3        0      0.991   0.563                   0.949
auto_accept (holdout)   57       54      1           2        0      0.982   0.557                   0.904
suggested               68       64      1           3        0      0.985   0.337                   0.918
suggested (holdout)     36       34      1           1        0      0.971   0.351                   0.855
```

Every stored rule equals the rule the matcher gives today for all 223 mentions (no
drift between the live rows and the code).

### Wrong auto-accept (1)

| pair_id | split | rule | why it is wrong |
|---|---|---|---|
| `m58-c1201` | holdout | name in neighbourhood | The post says "Madame Bonte Cafe on 84th UES". The brand has two Upper East Side shops, 318 E 84th St and 1834 2nd Ave (near E 95th St). `cafes` holds only the second, so it is the one strong name in the neighbourhood and the street in the post ("84th St", passed as the address hint) does not stop the link. |

Two more mentions of the same brand (`m75-c1201`, `m434-c1201`) and one of a brand
with "three midtown locations" (`m94-c568`) were also linked without review; they
are `unsure`, not wrong, because the text does not say which branch. All four come
from one cause: a brand has several branches in the hinted area and `cafes` has
only one of them. Proposed rule for a follow-up task (not a constant, so not done
here): when a numbered cross street in the mention is more than about three
streets from the chosen cafe's address, send the link to review instead of
accepting it.

### Wrong suggestion (1)

`m372-c311` (holdout, chain suggestion): "Butler on the south side" of Williamsburg
was suggested the Butler row at 101 North 8 Street. Suggestions stay in review, so
this costs a reviewer a click, not a wrong link.

### What the review rules leave unlinked

Of the 190 mentions with a `same` pair, 171 get that cafe back (107 linked, 64
suggested). The 19 that get no cafe are mostly chain names: 9 under the chain rule,
5 ambiguous, 2 address conflicts, 1 generic name, 1 no candidates, 1 no hint.
Of the 19 mentions whose pair is `different`, 17 get no cafe (correct).

### Label mix

By stratum:

| | same | different | unsure | total |
|---|---:|---:|---:|---:|
| auto | 107 | 1 | 3 | 111 |
| review_candidate | 19 | 17 | 8 | 44 |
| review_suggested | 64 | 1 | 3 | 68 |

By source type of the document:

| | same | different | unsure | total |
|---|---:|---:|---:|---:|
| blog | 87 | 1 | 2 | 90 |
| reddit | 86 | 16 | 6 | 108 |
| video | 17 | 2 | 6 | 25 |

By stratum and stored rule:

| | same | different | unsure | total |
|---|---:|---:|---:|---:|
| auto / address match | 59 | 0 | 0 | 59 |
| auto / name in neighborhood | 39 | 1 | 3 | 43 |
| auto / street match | 9 | 0 | 0 | 9 |
| review_candidate / review address conflict | 2 | 0 | 0 | 2 |
| review_candidate / review ambiguous | 5 | 3 | 1 | 9 |
| review_candidate / review borough only | 0 | 10 | 0 | 10 |
| review_candidate / review chain | 9 | 0 | 1 | 10 |
| review_candidate / review generic name | 1 | 0 | 0 | 1 |
| review_candidate / review no candidates | 1 | 1 | 0 | 2 |
| review_candidate / review no hint | 1 | 3 | 6 | 10 |
| review_suggested / address match | 3 | 0 | 0 | 3 |
| review_suggested / name in neighborhood | 6 | 0 | 0 | 6 |
| review_suggested / review ambiguous | 11 | 0 | 1 | 12 |
| review_suggested / review borough only | 12 | 0 | 1 | 13 |
| review_suggested / review chain | 12 | 1 | 0 | 13 |
| review_suggested / review descriptive name | 3 | 0 | 0 | 3 |
| review_suggested / review no hint | 12 | 0 | 1 | 13 |
| review_suggested / review other branch | 2 | 0 | 0 | 2 |
| review_suggested / review street conflict | 2 | 0 | 0 | 2 |
| review_suggested / street match | 1 | 0 | 0 | 1 |

Auto-accepts by source type: blog 62 correct; reddit 37 correct, 1 wrong, 2 not
judged; video 8 correct, 1 not judged.

## 4. Overture place matcher

```
places by rule (140 pairs, 69 labelled same)
                                n  correct  wrong  unlabelled  no_cafe  precision  recall
accept_name_distance           26       26      0           0        0      1.000   0.377
accept_phone_name_distance      5        4      1           0        0      0.800   0.058
new_no_match                    1        0      0           0        1          -   0.000
review_address                 32        1     24           7        0      0.040   0.014
review_address_no_coordinates   6        5      1           0        0      0.833   0.072
review_ambiguous_accept         4        2      0           2        0      1.000   0.029
review_name_distance           33       13      7          13        0      0.650   0.188
review_phone_distance          26        8     12           6        0      0.400   0.116
review_phone_no_coordinates     7        6      0           1        0      1.000   0.087

place accepts by name length
             accepts  false_accepts  false_accept_rate
one_token         30              1              0.033
multi_token        1              0              0.000
```

A place that now matches another cafe than the pair's is counted `unlabelled` (25
of the 110 review pairs: the matcher's best candidate today is a different row).

### Wrong accept (1)

`overture:afa06412-a732-4031-9e2a-74f814c9d20b-c1797`

The one-token false accept is an **accepted merge that is live today**: the Overture
place "Starbucks, 600 8th Ave" is attached to the cafe row STARBUCKS, 625 8 AVENUE
(the store inside the bus terminal). They are two stores, 95 m apart, on opposite
sides of the avenue. The matcher accepts it on equal phone plus name within 150 m
(the cafe row carries the same phone, which the merge itself may have copied onto
it). Undoing the merge is not in this task.

The other 29 accepted pairs are `same` (25 by name and distance, 4 by phone), and
one review pair, "Seven Grams Caffe" / "7 GRAMS CAFFE" at 76 Madison Ave, is now
accepted correctly (the only multi-token accept).

### Label mix by stored kind and rule

| | same | different | unsure | total |
|---|---:|---:|---:|---:|
| accepted (no stored rule) | 29 | 1 | 0 | 30 |
| review / review address | 1 | 30 | 0 | 31 |
| review / review address no coordinates | 5 | 1 | 0 | 6 |
| review / review ambiguous accept | 4 | 0 | 0 | 4 |
| review / review name distance | 15 | 15 | 1 | 31 |
| review / review phone distance | 9 | 19 | 3 | 31 |
| review / review phone no coordinates | 6 | 1 | 0 | 7 |

One-token: review 22 same, 36 different, 2 unsure; accepted 29 same, 1 different.
Multi-token: review 18 same, 30 different, 2 unsure.

### Recommendation for clearing the 1,339 pending reviews (not applied)

Measured on the 106 decided review pairs, with the name score the matcher computes
(`token_set_ratio` of the normalised names) and its own equal-street-address and
equal-phone signals:

| rule | pairs | same | different | reading |
|---|---:|---:|---:|---|
| name score >= 90 and equal street address | 21 | 21 | 0 | accept (Wilson lower bound 0.845) |
| name score < 70 and no equal phone | 40 | 1 | 39 | reject (0.975 different; the one `same` is "CoCo Bubble Tea East Coast" / "COCO FRESH TEA & JUICE") |
| more than 500 m apart | 15 | 0 | 15 | reject: another branch of the brand |
| name score 70 to 89 | 5 | 0 | 5 | reject, but only 5 pairs |
| name score >= 90, street address not equal | 31 | 11 | 20 | keep for a person |
| name score < 70 with an equal phone | 9 | 7 | 2 | keep for a person (renames, co-branded stores) |

By stored rule: an address-only review is `different` 30 times in 31 (two businesses
at one address); a name-and-distance review is 15 / 15; a phone-and-distance review
is 9 same / 19 different (chain and franchisee phones).
The accept rule would need its own task: it is a new rule, not a constant, and 21
pairs put its lower bound under 0.95.

### DOHMH name problems the wrong and hard pairs show

- Co-branded licences: "DUNKIN', BASKIN ROBBINS", "DUNKIN' / JIMMY JOHN'S".
- Registered name instead of the trading name: "WORK CAFE" (Aroma by Caffè Nero),
  "NEW BEE CAFE" (Bee Cafe), "COCO FRESH TEA & JUICE" (CoCo Bubble Tea), "THE LE LABO
  CAFE OF WILLIAMSBURG BROOKLYN N.Y.C".
- Store numbers and typos: "STARBUCKS COFFEE #49952", "STARBUCKS COFFE #55085",
  address "11011109 AVENUE OF THE AMERICAS".
- A landmark where the street address should be: "PENN STATION", "LEXINGTON AVE".
- Placeholder names: "? TEA", "?TEA".
- Old names on the Overture side: "Toby's Estate Coffee" (now Partners Coffee),
  "The New York Basics" (Artopolis Cafe).

## 5. Thresholds

Auto-accept precision on the mention set is 0.991 on all pairs and 0.982 on
`holdout`, both at least 0.95, so the two mention constants stay. The one-token
false-accept rate of the place matcher is 0.033, not above 0.05, so the six
`cafe_match` constants stay. No `report --set` run was needed and no live row is
re-matched.

| constant | value | decision |
|---|---:|---|
| `mention_match.AUTO_MATCH_NAME_SCORE` | 92 | kept |
| `mention_match.SUGGEST_NAME_SCORE` | 85 | kept |
| `cafe_match.ACCEPT_NAME_SCORE` | 90 | kept |
| `cafe_match.ACCEPT_NAME_DISTANCE_M` | 75 | kept |
| `cafe_match.ACCEPT_PHONE_NAME_SCORE` | 70 | kept |
| `cafe_match.ACCEPT_PHONE_DISTANCE_M` | 150 | kept |
| `cafe_match.ACCEPT_ADDRESS_NAME_SCORE` | 80 | kept |
| `cafe_match.ACCEPT_ADDRESS_DISTANCE_M` | 100 | kept |

`tests/test_task117_match_labels.py` asserts the two precisions on every run, so a
later matcher change that drops under 0.95 on these pairs fails CI.

## 6. Limits of the set

- **Size.** 108 judged auto-accepts, 55 of them in `holdout`. One wrong link moves
  the holdout precision by 0.018. The Wilson lower bounds (0.949 all, 0.904
  holdout) are under 0.95: the set shows the floor is met, not that it is met with
  95% confidence. 30 one-token accepts; one error is 0.033.
- **The one-token rate is measured only on merges already made.** All 30 labelled
  one-token accepts come from the `accepted` stratum; none of the 60 one-token review
  pairs is accepted by the matcher today. So 0.033 says how often an existing merge
  is wrong, not how the accept rules behave on new one-token places. With 1 wrong in
  30 the 95% Wilson upper bound of the rate is 0.167: the set does not show the rate
  is under 0.05, only that it was not measured above it.
- **One labeller**, an agent, in one pass. The owner spot-check of 20 pairs is in
  `docs/quality/2026-12-08_match_labels_spotcheck.md` and is not filled in yet.
- **Pairs task 65 had seen.** 105 of the 223 mention rows are in
  `tests/fixtures/suggestion_labels_task65.json` (66 of the 68 `review_suggested`
  pairs and 39 of the 44 `review_candidate` pairs), because task 65 labelled every
  review row that existed on 2026-11-29 and tuned the suggestion rules on them. They
  were labelled afresh here, but the suggestion numbers are on rows the rules were
  built against. None of the 111 auto-accepts was in task 65's set.
- **`unsure` pairs are not errors and not successes.** 14 mention pairs (a brand
  with several branches and no area in the text) and 4 place pairs. Three unsure
  mention pairs are auto-accepts; if all three were wrong the precision would be
  107 / 111 = 0.964.
- **Accepted pairs are inflated** (task 116 review). An accepted-merge place pair is
  re-matched against a cafe row that already carries that place's own data (its
  phone, its website), so the accept rules fire more easily than they did when the
  merge was made. The wrong accept above is accepted on such a phone.
- **Accepted pairs are a plain seeded pick** (task 116 review). The accepted export
  has no stored rule (null on all 1,048 live rows), so the 30 accepted pairs are not
  spread across the accept rules: 25 came back by name and distance, 5 by phone, and
  the address accept rule has no pair at all.
- **Places are matched against today's `cafes`** (task 116 review), including cafes
  created later from other Overture places. A place that now matches such a cafe is
  counted `unlabelled`: 25 review pairs here.
- Mention text is English Reddit, blogs and video captions about laptop-friendly
  cafes; place pairs are Overture only (no OSM pairs).
- The live `cafe_mentions` rows and the pending reviews are untouched; nothing was
  re-matched or cleared.

## 7. Reproduce

```
python - <<'PY'
import json
snap = json.load(open("tests/fixtures/match_labels/cafes_snapshot.json"))
json.dump(snap["cafes"], open("/tmp/cafes.json", "w"))
PY
uv run python -m pipeline.matching.evaluate check tests/fixtures/match_labels/mention_pairs.json --require-labels --min-pairs 200
uv run python -m pipeline.matching.evaluate check tests/fixtures/match_labels/place_pairs.json --require-labels --min-pairs 130
uv run python -m pipeline.matching.evaluate report --cafes /tmp/cafes.json \
  --mentions tests/fixtures/match_labels/mention_pairs.json \
  --places tests/fixtures/match_labels/place_pairs.json
```
