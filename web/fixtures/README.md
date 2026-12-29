# Fixture snapshot

`dataset.json` is a small snapshot of real rows from the NYC Cafe Finder
database. The viewer, its checks and the UX check read it, so none of them needs
a database key. Its shape is the `Dataset` type in `src/lib/data/types.ts`,
validated by `datasetSchema` in `src/lib/data/schema.ts`; the tests are in
`src/lib/data/fixture.test.ts`.

Snapshot taken on 2026-12-08. Cafe coordinates (`latitude`, `longitude`) were
added on 2026-12-09 (task 169); no other value changed.

On 2026-12-28 (task 283) four Williamsburg cafes (287, 611, 1172, 2562), their
seven live mentions (373, 446, 529, 533, 2347, 2409, 2919) and four documents
(197, 455, 467, 486) were added. Existing rows and `meta.generated_at` did not
change.

| Section        | Rows | Table                |
| -------------- | ---- | -------------------- |
| `cafes`        | 47   | `cafes`              |
| `mentions`     | 72   | `cafe_mentions`      |
| `documents`    | 39   | `documents`          |
| `creators`     | 5    | `content_creators`   |
| `matchReviews` | 9    | `cafe_match_reviews` |

## How it was produced

Cloud agents have no application key, so the rows were read with the Supabase
MCP `execute_sql` tool, against the project named in the repository's
`CLAUDE.md`. Only the read-only statements below were run. Nothing was written
to any table.

Each statement returns one section already shaped as JSON. The result was
copied into `dataset.json` with the keys put in the order the spec lists them.
`meta` was added by hand: `generated_at`, `origin: "fixture"` and the row
counts.

Every copied row was then checked against the database: an md5 of the row as
Postgres prints it was computed with a further read-only statement and compared
with an md5 of the same row rebuilt from the file. All 157 rows matched. The API
prints a number such as `100.0` as `100`, so numbers were compared after that
trailing `.0` was removed on both sides; no value differs numerically.

On 2026-12-09 (task 169) the 43 cafe rows were checked again after `latitude`
and `longitude` were added: each file row, as `jsonb` with all 15 keys, was
compared by md5 with the same `jsonb_build_object` built from the live row, in
one read-only statement. All 43 matched; none differed or was missing.

Coordinates are double precision. The MCP session prints them with
`extra_float_digits = 0` (15 significant digits), which rounds some values, so
any future copy must run `set extra_float_digits = 3;` in the same read-only
`execute_sql` call as the select. The coordinates in the file were copied that
way, and a further read-only check found all 43 equal to the live
`double precision` values.

The 15 rows added on 2026-12-28 were read and checked the same way, with
`set extra_float_digits = 3;`: the md5 of each file row matched the md5 of the
live row.

`cafes.opening_hours` (task 310) is null for all cafes in the database, so the
file and the cafes statement below leave it out. Add it to that statement's
select list at the next regeneration.

## What is in it, and why

- The 8 cafes whose mentions disagree on an attribute (417, 568, 608, 739, 1049,
  1201, 1599, 3194) with all 23 of their live mentions.
- 10 more cafes that each have one matched mention needing review (142, 463,
  478, 980, 1109, 1181, 1516, 1987, 2037, 2435). With cafes 568, 1049, 1599 and
  3194, and cafes 1172 and 2562 below, that makes 16 cafes with a matched mention
  needing review.
- 4 Williamsburg cafes with all 7 of their live mentions, so that an example
  search there has evidence-backed results: 287 (BRIGHT SIDE, no outlets or
  wifi), 611 (DEVOCION, many outlets, laptop friendly), 1172 (LOAF ON PAPER,
  quiet only on a mention needing review) and 2562 (Café Miguel). Cafe 611's
  candidates tie on name score, so it is an identity-doubt cafe.
- Every cafe's `latitude` and `longitude` (map coordinates) as stored, both
  null for cafe 163, which has no coordinates in the database (42 live cafes
  have none). All others lie inside New York City; at least three
  `work_friendly` cafes (20, 22, 24) have coordinates.
- 25 cafes with no mention at all. Together with the others they cover the five
  boroughs and a cafe with no borough (163), the 7 categories and no category,
  `work_friendly` true and null, and both `match_exclude` values with their
  reason (37 and 268 `generic_name`; 45 and 49 `not_a_cafe`).
- 32 live mentions with no cafe: both live `negative` mentions (741, 760),
  mentions scored exactly 0, mentions with several candidates, one with the rule
  `review_address_conflict` (542), one with a legacy candidate that has no
  `name_score` or `distance_m` (108), and all four sentiment values.
- 9 pending match reviews whose candidate is one of 8 included cafes (142, 417,
  478, 568, 798, 1049, 1181, 3438).
- Every document and creator those mentions refer to. The documents cover all
  four source types (video, reddit, blog, review).

Cafe ids inside `match_candidates` and review `reasons` often point at cafes
that are not in the snapshot. That is expected: only `cafe_id` on a mention and
`candidate_cafe_id` on a review are guaranteed to resolve.

## Pairs that disagree

Cafe and attribute pairs where the snapshot holds at least two mentions of the
cafe with different values, on attributes that can be compared. They are the
same seven pairs as in the task's acceptance criteria; the live data had not
moved on the day of the snapshot.

- (417, wifi)
- (608, crowding)
- (739, outlets)
- (1049, wifi)
- (1201, laptop_friendly)
- (1599, laptop_policy)
- (3194, wifi)

Four more pairs differ only in free text and are not contradictions: cafe 568 on
`what_to_order`, cafe 608 on `best_times`, and cafes 1049 and 3194 on `vibe`.

The pairs statement below also returns cafe 611 on `seating_types`: mention 533
says `couches` and mention 2919 says `communal_table`. A cafe can have both
kinds of seating, and the app does not count this as a contradiction, so the
pair is not in the list above.

## Privacy

- Left out entirely: the full text and raw metadata of documents, cafe telephone
  numbers, raw place-source records and every harvest column.
- `account_handle` and `account_url` are null for a document that has no
  `creator_id`, unless it is a blog. Individual Reddit and review authors are
  therefore not in the file. The documents statement does this itself.
- No key, token or project address is in the file.

## The statements

Run them in this order; the ids are fixed, so the same rows come back as long as
they still exist and the mentions are still live.

Cafes:

```sql
select jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'chain', c.chain, 'category', c.category,
    'work_friendly', c.work_friendly, 'match_exclude', c.match_exclude,
    'match_exclude_reason', c.match_exclude_reason, 'address', c.address,
    'borough', c.borough, 'zipcode', c.zipcode, 'source', c.source,
    'website', c.website, 'is_airport', c.is_airport,
    'latitude', c.latitude, 'longitude', c.longitude
  ) order by c.id) as cafes
from cafes c
where c.id in (
  417, 568, 608, 739, 1049, 1201, 1599, 3194,
  142, 463, 478, 980, 1109, 1181, 1516, 1987, 2037, 2435,
  20, 22, 24, 37, 45, 49, 54, 58, 72, 73, 163, 179, 268, 434, 648, 798, 809,
  985, 1234, 1449, 1551, 2210, 2211, 2368, 3438,
  287, 611, 1172, 2562
);
```

Mentions (live only). It was run in five parts to keep each result small: the
first two `cafe_id` halves, then the listed ids in three groups. The mentions
added on 2026-12-28 are listed by id in the last group. The combined statement
is:

```sql
select jsonb_agg(jsonb_build_object(
    'id', m.id, 'document_id', m.document_id, 'cafe_id', m.cafe_id,
    'raw_name', m.raw_name, 'location_hint', m.location_hint,
    'attributes', m.attributes, 'sentiment', m.sentiment,
    'evidence', m.evidence, 'match_score', m.match_score,
    'needs_review', m.needs_review, 'match_reasons', m.match_reasons,
    'match_candidates', m.match_candidates
  ) order by m.id) as mentions
from cafe_mentions m
where m.superseded_at is null
  and (
    m.cafe_id in (417, 568, 608, 739, 1049, 1201, 1599, 3194)
    or m.id in (153, 176, 198, 208, 243, 423, 654, 757, 759, 763)
    or m.id in (
      52, 60, 78, 80, 82, 84, 86, 87, 92, 104, 107, 108, 159, 170, 201, 206,
      207, 224, 337, 384, 418, 480, 542, 551, 567, 586, 588, 594, 603, 644,
      741, 760, 373, 446, 529, 533, 2347, 2409, 2919
    )
  );
```

Documents those mentions refer to, with the account hidden where the privacy
rule says so:

```sql
with chosen as (
  select m.document_id
  from cafe_mentions m
  where m.superseded_at is null
    and (
      m.cafe_id in (417, 568, 608, 739, 1049, 1201, 1599, 3194)
      or m.id in (153, 176, 198, 208, 243, 423, 654, 757, 759, 763)
      or m.id in (
        52, 60, 78, 80, 82, 84, 86, 87, 92, 104, 107, 108, 159, 170, 201, 206,
        207, 224, 337, 384, 418, 480, 542, 551, 567, 586, 588, 594, 603, 644,
        741, 760, 373, 446, 529, 533, 2347, 2409, 2919
      )
    )
)
select jsonb_agg(jsonb_build_object(
    'id', d.id, 'source_type', d.source_type, 'source_name', d.source_name,
    'url', d.url, 'creator_id', d.creator_id, 'title', d.title,
    'published_at', d.published_at, 'collected_at', d.collected_at,
    'media_kind', d.media_kind,
    'account_handle', case
      when d.creator_id is null and d.source_type <> 'blog' then null
      else d.account_handle end,
    'account_url', case
      when d.creator_id is null and d.source_type <> 'blog' then null
      else d.account_url end
  ) order by d.id) as documents
from documents d
where d.id in (select document_id from chosen);
```

Creators of those documents. The list is derived from the same chosen mentions,
so it follows them when the mention ids change (on 2026-12-08 it returned
creators 4, 11, 12, 15 and 19):

```sql
with chosen as (
  select m.document_id
  from cafe_mentions m
  where m.superseded_at is null
    and (
      m.cafe_id in (417, 568, 608, 739, 1049, 1201, 1599, 3194)
      or m.id in (153, 176, 198, 208, 243, 423, 654, 757, 759, 763)
      or m.id in (
        52, 60, 78, 80, 82, 84, 86, 87, 92, 104, 107, 108, 159, 170, 201, 206,
        207, 224, 337, 384, 418, 480, 542, 551, 567, 586, 588, 594, 603, 644,
        741, 760, 373, 446, 529, 533, 2347, 2409, 2919
      )
    )
)
select jsonb_agg(jsonb_build_object(
    'id', k.id, 'name', k.name, 'niche', k.niche,
    'tiktok_handle', k.tiktok_handle,
    'instagram_handle', k.instagram_handle,
    'youtube_handle', k.youtube_handle
  ) order by k.id) as creators
from content_creators k
where k.id in (
  select d.creator_id
  from documents d
  where d.id in (select document_id from chosen)
);
```

Pending match reviews:

```sql
select jsonb_agg(jsonb_build_object(
    'id', r.id, 'source', r.source, 'source_id', r.source_id,
    'candidate_cafe_id', r.candidate_cafe_id, 'score', r.score,
    'reasons', r.reasons, 'status', r.status
  ) order by r.id) as match_reviews
from cafe_match_reviews r
where r.status = 'pending'
  and r.id in (702, 715, 786, 1492, 1688, 3896, 4278, 4329, 4870);
```

The pairs listed above come from this statement (`attribute_evidence` is a view
over live mentions):

```sql
select cafe_id, attribute
from attribute_evidence
where cafe_id is not null
group by cafe_id, attribute
having count(distinct value::text) > 1
order by cafe_id, attribute;
```

## Taking a new snapshot

Run the statements again through the Supabase MCP tool, replace the sections of
`dataset.json`, set `meta.generated_at` and `meta.counts`, then run `npm test`.
If the pairs statement returns a different list, change the list under "Pairs
that disagree": later tasks test against it. Keep the file under 600,000 bytes,
80 cafes and 160 mentions.
