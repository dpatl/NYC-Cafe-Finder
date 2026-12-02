# Extraction guide for agent runs

How to read harvested documents and write a mentions file that
`pipeline.extract.mentions.validate` accepts and a reviewer would agree with.
The rules come from the task 36 pilot check
(`docs/quality/2026-11-29_pilot_quality.md`, changes 2 and 3 and section 4).
Every example below is invented.

## The file

Write one JSON file per run with `"vocab_version": "v2"` and
`"extractor_version": "agent-<model>-v1"`. The file always uses the `-v1` form.
A re-extraction that must be told apart from earlier rows names its generation
when it runs prepare: `--extractor-version agent-<model>-v<N>` sets the version
stored on every row, including rows the upsert updates in place (task 59 used
`agent-claude-opus-5-5-v2`). The format and the allowed values are
in `pipeline/extract/mentions.py` and `pipeline/extract/vocab.py`. Vocabulary v2
is v1 plus three values: `outlets` `"some"`, `wifi` `"weekdays_only"` and
`seating_types` `"booths"`. Older v1 files stay valid against v1.

```json
{
  "vocab_version": "v2",
  "extractor_version": "agent-example-model-v1",
  "documents": [
    {
      "document_url": "https://example.com/post/1",
      "mentions": [
        {
          "cafe_name": "Blue Kettle",
          "location_hint": "Harlem",
          "borough": "Manhattan",
          "address_hint": "125th St",
          "sentiment": "positive",
          "attributes": {
            "outlets": {"value": "some", "evidence": "outlets under the window bar"},
            "closes": {"value": "24:00", "evidence": "you can work until midnight"},
            "open_late": {"value": true, "evidence": "you can work until midnight"},
            "seating_types": {
              "value": ["communal_table"],
              "evidence": "Both of these have big communal tables",
              "scope": "list"
            }
          }
        },
        {
          "cafe_name": "Hollow Stool",
          "location_hint": "Harlem",
          "borough": "Manhattan",
          "address_hint": null,
          "sentiment": "positive",
          "attributes": {
            "seating_types": {
              "value": ["communal_table"],
              "evidence": "Both of these have big communal tables",
              "scope": "list"
            }
          }
        }
      ]
    }
  ]
}
```

Every attribute needs `evidence`: a quote copied exactly from the document body
(same case, whole words, 12 to 300 characters, at least two words). The quote
must state the value. If nothing in the text states it, leave the attribute out.
`"scope": "list"` marks an attribute that comes from a whole-list claim (see
"Hedged and whole-list claims"). Leave `scope` out for venue-specific
statements.
Do not infer a value. "Most places make you bring a hotspot, but Blue Kettle is
great" says nothing about Blue Kettle's wifi.

## Hooks and headlines are not evidence

A hook is the headline, opening line or SEO line of a list post, such as "cafes in
nyc where you can work all day" or "quiet cafes with plants". It names the topic
of the list. It does not make a claim about each pin. Lists often pin bars and
restaurants next to cafes.

- In a post about several venues, a hook is evidence for **no** venue. Do not
  store `laptop_friendly = yes` for every pin because the headline says "work
  spots".
- Find the sentence about that venue instead ("Blue Kettle has a back room full
  of laptops") and quote that. If there is none, leave the attribute out.
- A hook quoted only for the first pin is still a hook. Its closeness to the
  first name does not make it a claim about that venue, so in a multi-venue post
  do not use it for any venue.
- Never mark a hook as `scope: "list"`, even when it contains a list word
  ("these", "all", "every"). "all the cafes in nyc where you can work all day"
  is a hook, not a list claim.
- In a single-venue post, the headline is about that venue and counts as direct
  evidence.

### Second sentences shaped like SEO lines

Captions often follow the hook with a second sentence that sounds like the hook
but quantifies over the pins: "these laptop spots in the lower east side, west
village and greenpoint have back tables and crowds that are mostly on macbooks".
It counts as a whole-list claim only when both are true:

1. It is not the caption's hook line. The hook line is the caption's first
   sentence (or its headline or cover text). A sentence after it is a candidate;
   the first sentence never is, whatever list words it holds.
2. It is unhedged under "Hedged and whole-list claims": no "most of them", "some
   of these" or "a few" about the venues. A word that describes the crowd or the
   room inside each venue ("crowds that are mostly on macbooks") is not a hedge
   over the venues.

When both hold, keep only the value the sentence states ("have back tables" and
laptop crowds give `laptop_friendly = "yes"`), quote that sentence, and mark it
`"scope": "list"`. Invented examples:

- "quiet cafes in nyc for reading. these three in harlem and astoria have
  couches and no music." The second sentence is not the hook and is unhedged:
  `seating_types` `["couches"]` with `scope: "list"` for each of the three. It
  does not give `noise`: "quiet" sits in the hook.
- "cafes in nyc where you can work all day. these spots in soho have laptop
  tables, though a few ban laptops on weekends." Hedged by "a few": store no
  `laptop_friendly` and no `laptop_policy` from it.
- "these laptop spots in brooklyn have big tables and fast wifi." as the first
  sentence of the caption: it is the hook line, so it is evidence for no pin.

This settles document 3 (contested in the task 53 review): its "these laptop
spots in the lower east side, west village and greenpoint have back tables ..."
is the second sentence and unhedged, so its `laptop_friendly` list claim stands.

## Hedged and whole-list claims

A claim about the whole list counts for each venue in it only when all three of
these are true:

1. It explicitly covers every listed venue: "these five", "all of these", "all
   those are", "each of them", "both".
2. The document does not hedge it. A hedge such as "most of them", "some of these"
   or "a few" is evidence for **no single venue**, since you cannot tell which
   venues it covers. Catching hedges is your job. The validator cannot see a
   hedge: a quote containing "these" passes with `scope: "list"` even when the
   next sentence says "most of them".
3. The value is the claim itself, not something read into the list's theme.

Examples:

- "All five of these have big communal tables": `seating_types` includes
  `communal_table` for each of the five.
- "These five have laptop tables, and most of them are laptop friendly on
  weekdays": hedged. Store no `laptop_friendly` from it.
- A claim that is part of the opening hook is still a hook, even if it says
  "these five".

When you keep a whole-list claim, quote the list sentence itself, not the hook,
give the same quote to every venue it covers, and write `"scope": "list"` on each
of those attributes (see the example under "The file"). The front end ranks
list-scoped values below venue-specific statements.

What the validator checks (task 51): in a document with several mentions, a
quote used by two or more mentions is rejected as `shared_evidence` for each of
them, with two exceptions:

- **The quote names the venue.** A venue whose own name is inside the quote keeps
  it; only the other venues sharing it are rejected. "Larkspur Lane has fast
  wifi" stays with Larkspur Lane even if you also gave it to another pin by
  mistake. A quote that names every venue sharing it, such as "I've done work at
  Hide and Seek and Sweetleaf", is kept for all of them, with or without
  `scope`.
- **A marked list claim.** The attribute has `"scope": "list"` and the quote
  contains a list word: "these", "each", "every", "both" or "those" as a whole
  word, or "all" used as a quantifier. "All" counts only when the next word is
  "of", "these", "those", "have", "are" or "do" ("all of these", "all have
  couches", "All those are"), or when it ends the clause ("I love them all.").
  "work all day" and "All laptop friendly" do not count. For those, quote a
  sentence that quantifies, or leave the attribute out.

Only quotes that pass their own checks count as shared: an attribute rejected for
its value or quote does not make a sibling's quote shared. The validator cannot
tell a hook or a hedge from a real list claim, so those rules are yours:

- Never mark a hook as a list claim, whatever words it contains.
- Hedged claims never count, with or without `scope`.

## Opening and closing times

Turn time phrases into `opens`, `closes` and `open_late`. Times are `"HH:MM"`,
24-hour. `closes` runs from `"24:00"` to `"29:59"` for after-midnight closes.
`open_late` is `true` when the place closes at or after 21:00, and it must agree
with `closes`. The validator rejects both if they conflict.

| Text | Store |
| --- | --- |
| "open until midnight" | `closes = "24:00"`, `open_late = true` |
| "free wifi and plugs from 7am" | `opens = "07:00"` (plus `wifi` and `outlets`) |
| "stays open til 2am" | `closes = "26:00"`, `open_late = true` |
| "open til 11" in a late-night post | `closes = "23:00"`, `open_late = true` |
| "closes at 6" about a cafe | `closes = "18:00"`, `open_late = false` (a cafe does not close at 6am) |
| "open 24/7" | `open_late = true` only |

A time for something you can only do while the venue is open ("work until
midnight", "free wifi until 2am") also states the hours. "from 7am" gives only
`opens`, so do not guess `closes`. Use the 12-hour reading the text makes clear.
If am or pm is ambiguous, leave the time out. "closes at 6" is unambiguous for a
cafe, or when the post itself says evening. "open til 2" in a post about a bar
that also serves brunch is not.

## Outlets and wifi: record presence

If the text says outlets or wifi exist but not how many or how good, record their
presence. Do not drop them and do not guess an amount.

- `outlets`: "has outlets", "plugs by the window" → `"some"`. "a lot of plugs",
  "outlets at every table" → `"many"`. "only two outlets" → `"few"`. "no outlets"
  → `"none"`.
- `wifi`: "free wifi", "it has wifi" → `"available"`. "fast wifi" → `"good"`.
  "spotty wifi" → `"unreliable"`. "no wifi" → `"none"`. "wifi on weekdays only"
  or "the wifi is off on weekends" → `"weekdays_only"`.
- A list like "wifi, outlets, big windows" about one venue gives both
  `wifi = "available"` and `outlets = "some"`. You can use the same quote for both.
- "booth" or "booths" goes in `seating_types` as `"booths"`.

## Street hints go in address_hint

Put any street, cross-street or address the text gives for the venue in
`address_hint`, even partial ones. The matcher uses it to choose between
branches. Keep the neighbourhood in `location_hint`.

- "Blue Kettle (125th)" → `address_hint: "125th St"`.
- "Hollow Stool on Coney Island Ave" → `address_hint: "Coney Island Ave"`.
- "the one on 84th" → `address_hint: "84th St"`.
- A cross-street pair such as "on 3rd and 12th" → `address_hint: "3rd Ave & 12th St"`
  when the text makes the avenue and street clear, otherwise copy it as written
  ("3rd and 12th").
- No street in the text → `address_hint: null`. Do not look up or invent an
  address.

## One mention per venue in guide posts

A guide post or list (numbered items, emoji-headed items, map pins, "1. Blue
Kettle ... 2. Hollow Stool ...") gets one mention per venue or pin (a non-cafe
venue only when it passes "Non-cafe venues"), even when the
post says little about some of them. Read each item for what it states (a drink
to order, the vibe, the price). Give each mention only the attributes stated
next to its own name, or by a whole-list claim that meets the rule in "Hedged
and whole-list claims". A venue with nothing quotable still gets a mention: give
it its own line as top-level `evidence` and no attributes (see "Venue-only
mentions"). Do not pad it with guesses.

In a document with several venues, the venue name nearest to a quote must be the
mention's own name (task 51; it replaces the earlier 400-character window). That
check is skipped for `"scope": "list"`, since a list claim sits nearest to only
one of its venues.

If one venue appears twice in a document, write one mention for it with all its
attributes.

## Non-cafe venues

Lists and threads name hotels, libraries, bars, restaurants, bookstores, bakeries
and donut shops next to cafes. The same rule applies in a guide post and in a
thread: such a venue gets a mention only when the text presents **that venue** as
a place to sit with coffee or tea, to work or to study (for restaurants and other
food-first venues, the test in "Restaurants and other food-first venues"
below). Otherwise skip it, with no mention
at all, not even a venue-only one.

- The presentation must be in the venue's own line, its own sentence or the
  comment that names it. The hook of a guide post and the question at the top of
  a thread never count: "work spots in nyc" over a list of pins, or "any good
  laptop cafes?" above a bare "Glass Tumbler Bar", says nothing about that
  venue, just as a hook is evidence for no venue's attributes.
- Treat a venue as a cafe unless its name or the text shows it is one of these
  kinds ("... Hotel", "... Public Library", "bookstore", "a cocktail bar", "a
  bakery", "a restaurant", "a steakhouse"), or it is widely known as a cocktail
  or beer bar or as a restaurant. Outside knowledge works in one direction only:
  it may confirm that a venue is a bar or a restaurant, never that it is a cafe, and never that a hotel, library or bookstore is presented for
  coffee, work or study; only the text can do that.
  - Skip: a bare "📍 Gilded Coupe" when Gilded Coupe is a widely known cocktail
    bar, even though its name does not say "bar".
  - Still skip: a bare "📍 Larch Hotel", even if you know its lobby has a coffee
    bar. Knowledge cannot make it a cafe or present it for work.

  Otherwise do not guess from a name: a bare restaurant-sounding name stays a
  cafe pin unless the text or outside knowledge shows it is a restaurant; then
  judge it by "Restaurants and other food-first venues" below. Coffee shops, tea houses and tea rooms are cafes. A cafe or tea room
  inside a hotel or bookstore that the text presents for coffee or tea is a
  cafe.
- Once a non-cafe venue passes, treat it like any other venue: its own
  attributes, or a venue-only mention with its own line.

Invented examples:

- "I study at the Ferngrove Public Library most mornings": counts (study).
- "📍 Ferngrove Library" in a list whose hook says "places to work": skip.
- "Larch Hotel's lobby has a coffee bar and nobody minds laptops": counts.
- "📍 Larch Hotel" with "a hotel lounge in soho" in the hook: skip.
- "Glass Tumbler Bar does espresso by day and I write there": counts. "Glass
  Tumbler Bar" alone as a thread reply: skip.
- "Paper Moon Books has a little cafe in the back where I read": counts.
  "Paper Moon Books" alone: skip.
- "Ring Theory Donuts, get the maple": skip (a donut to order, no coffee or
  seat). "Ring Theory Donuts has a counter where I take my coffee and laptop":
  counts.
- "The Velvet Room Tea at the Larch Hotel, scones and clotted cream in the
  garden room": a tea room, so a cafe.

**Bars re-checked in task 71.** Kept, each presented for work in its own comment:
Lions Head Tavern, Baileys and Full Shilling (doc 216), Gold Star Beer Counter, South
Street Beer, Sharlenes and Burp Castle (doc 213), Kings County Brewers Collective (doc
206). Burp Castle's own comment says "you'll see people coworking quietly", so it passes
the rule as written and its evidence quotes that line. The top reply under it disputes
the claim ("bringing a laptop in there would be a definite misread of the vibe"). The
owner decided (2026-12-02, task 75) to keep Burp Castle for now, so it stays active and no
rule lets a reply rebut a comment.
Superseded: Evil Twin (doc 216, "a shockingly good setup for this": "this" is only the
thread's question).

### Public spaces and food halls

Piers, plazas, atriums, privately owned public spaces (POPS), museums, markets and
food halls are not cafes either (task 71). Such a space gets a mention only when the
space's own line, sentence or comment presents one of these:

- a cafe or coffee bar inside it ("the coffee bar closes at 6pm", "a partially
  outdoor cafe where one could sit and work"), or
- the space itself as a place to work or study, **with its seating described**
  ("a big area with lots of couches and tables where people do work").

A bare name, a hook, or a line about food vendors, views or a rooftop alone is not
enough, and neither is "you can study there" with no seating. A food-hall vendor that
passes is judged as a restaurant (below) unless it is a cafe or coffee bar. Put the
space's own name in `cafe_name` ("Pier 57"), or the cafe's name when the text names it.

Invented examples:

- "Harbor Pier 9 has a coffee bar on the ground floor and long tables by the
  windows": counts (a coffee bar inside).
- "The atrium at 10 Ferngrove Plaza has dozens of tables and chairs and people
  working on laptops all day": counts (space for work, seating described).
- "📍 Harbor Pier 9" under a "places to work" hook: skip.
- "Ferngrove Market food hall, great tacos and a rooftop": skip.
- "You can study at the Ferngrove Plaza atrium": skip (no seating, no cafe).

Re-checked in task 71: Pier 57 in documents 214 (couches and tables where people
work) and 217 (its coffee bar) and The Cloisters in document 214 (its cafe, "where
one could sit and work") pass.

### Venues outside New York City

Only venues in the five boroughs get a mention. Threads drift: a Williamsburg thread
can hold a reply listing someone's favourite cafes in another city. Skip a venue when
the text places it outside NYC, or when it is widely known as a venue of another city
and nothing in the text places it in NYC; a list of several such venues together is
strong evidence. Outside knowledge works in one direction here too: it may show that a
venue is elsewhere, never that a named place is in NYC. Task 71 superseded five
Chicago cafes from one reply in document 191 (The Wormhole, Caffe Streets, Ipsento
606, Goddess and the Grocer, Gallery Cafe).

### Restaurants and other food-first venues

Owner decision (2026-12-02): restaurants are not cafes. The same goes for every
food-first venue: steakhouses, diners, BBQ and hot pot places, pizza bars,
brunch restaurants, food stalls and food-hall vendors. Such a venue gets a mention
when the text presents **both** of these for that venue (a full pass), or when it is
a close call (below):

1. **A cafe-like drinks offering**: coffee, tea or espresso drinks (a coffee
   counter, a coffee side, "drip coffee", "lattes", afternoon tea). Food alone, or
   drinks that are only cocktails, beer, wine or soft drinks, is not enough.
2. **Ample space where working or co-working is welcome or encouraged**: the
   text says there is room to settle in (communal tables, lots of seating, a big
   lounge, "a ton of comfy chairs") **and** that people work, study or bring
   laptops there.

**Close calls are allowed** (owner decision 2026-12-02, task 75). A restaurant whose
own text welcomes laptop work, working or studying counts even when the text states
no ample space: "a great place to work", "where you can open your laptop", "calm
enough to work", "people are always working there". The owner restored Queensboro,
Café Maud and Citizens of Soho as close calls. Citizens of Soho states no coffee or
tea, so a close call does not need the drinks half either: the work welcome decides.
What still fails: space or drinks with no word on working ("plenty of tables",
afternoon tea alone), a question about working there ("has anyone tried working at
...?"), food only, and a bare pin.

The work welcome must be in the venue's own line, sentence, paragraph or comment, as
for any non-cafe venue; a "work spots" hook or a thread's question never supplies
it, nor either half of a full pass. Outside knowledge may confirm that a venue is a restaurant (Kiki's,
C as in Charlie, Cafe Cluny), never that it qualifies; only the text can do that.
Without such knowledge or a text that says so, the default stands: a bare name is
a cafe pin, and a place the text calls a cafe, coffee shop, bakery-cafe or tea
room is a cafe. But a venue that the text or outside knowledge shows is a
restaurant, including a hybrid "restaurant/cafe" or "a mix between a brunch spot
and a cafe", is judged by this restaurant rule even when its name or the text
also calls it a cafe (Café Maud, Cafe Cluny). Afternoon tea served by a restaurant does not make the restaurant
a tea room: it supplies the drinks half only.

Invented examples:

- Counts: "Ember & Rye is a restaurant by night, but by day the front room is
  an espresso bar with long communal tables full of people on laptops, and the
  staff are happy to have you stay." (espresso drinks; long communal tables and
  laptops welcome.)
- Counts as a close call: "Ember & Rye does a decent coffee and nobody minds a
  laptop" (laptops welcome; no word on space, which a close call does not need).
- Skip: "📍 Ember & Rye Steakhouse, get the dry-aged ribeye and the creamed
  spinach" (food only), and also "Ember & Rye has a big dining room and a great
  espresso martini" (space and drinks, but no word on working).

**Food-first venues at the cafes level** (owner decision 2026-12-02, task 75). A
`cafes` row for a food-first venue, a restaurant, fast-food outlet or deli (reason
kinds `restaurant`, `fast_food`, `grocery_deli`), is flagged
`match_exclude = 'not_a_cafe'` whatever its setting, unless a kept mention passes the
restaurant rule above for that row, in full or as a close call. A museum, pier or
airport does not make a restaurant a cafe: task 75 flagged 3423 Aviator Grill At
Intrepid again, and 4327 Beecher's at LaGuardia stays flagged as a food-first venue.
A flagged row is never offered as a candidate and a mention is never linked to it,
unless the row is a recorded exception: a food-first row whose kept mention passes
stays unflagged so that mention can link to it, and each such exception is recorded
in a manifest. The one recorded exception is 3695 Café Maud, whose mention 120 passes
as a close call (`2026-12-02_task75_food_first_flags_manifest.json`). A bar & grill
row (a bar-and-grill such as 3895 The Archway Bar & Grill) is judged by the bar rule,
which wins over the food-first rule, so it stays unflagged and each mention of it is
judged as a bar. Chains stay unflagged (see "Use the real cafe name").

Task 69 applied this rule to every active mention
(`supabase/loads/2026-12-02_restaurant_rule_supersede.sql`, manifest
`2026-12-02_restaurant_rule_manifest.json`) under the stricter two-half wording
and superseded 14 mentions. Task 75 re-checked all 14 under the close-call rule
(`supabase/loads/2026-12-02_task75_close_call_restore.sql`, manifest
`2026-12-02_task75_close_call_manifest.json`) and restored five as close calls:
Queensboro ("a great place to work"), Café Maud ("pizza spots where you can open
your laptop"), Citizens of Soho ("calm enough to work"), daily provisions in doc 24
("People are always working at daily provisions around 8pm") and Cafe Cluny ("dig
into your notes", "perfect for studying offline"; still "the least laptop-friendly
on this list").

Nine stay superseded, none with a work welcome in its own text: restaurant posts
with no work at all (Kiko, Norte New York, JONGRO BBQ MARKET, CHAAT DOG, SEE JOY),
bare restaurant pins under a "work spots" hook (kiki's, c as in charlie in doc 29),
McCarren Parkhouse (only a question about its wifi, answered "Not good. I had to hot
spot") and Afternoon Tea at Majorelle (tea but no work). Blank Slate Coffee & Kitchen ("a coffee shop mixed with a
restaurant", large communal tables with freelancers working) and K'Far (a coffee
side with "a ton of comfy chairs and some outlets", "an upgraded WeWork") pass.

**11 Howard (document 1), revisited.** Task 53 kept 11 Howard as a venue-only pin
of a guide post. Its only line is "📍 11 Howard"; the only text calling it a
place to work is the caption's opening framing ("where to work in nyc after 10pm
... to a hotel lounge in soho"), which does not name it. Under this rule it
is skipped. Likewise doc 29's bar pins ("📍 funny bar", "📍 bar contra") rest only
on the hook. In doc 18, by contrast, "I also really enjoy working at the
Jefferson Market Public Library" presents the library as a work spot, so it
counts. Those documents are fixed when they are next re-extracted.

Task 60 re-extracted them under this rule
(`supabase/loads/2026-11-29_noncafe_reextract_supersede.sql`):

- Skipped: 11 Howard (doc 1); funny bar, bar contra, bar revival and double chicken
  please (doc 29, bare pins under a "work spots" hook; double chicken please is a
  well-known cocktail bar); in doc 18, Beer Run ("on a nice day when they open the
  front windows" says nothing of coffee, work or study), Greats of Craft (a
  well-known beer bar, named bare), the drama book shop (a bookstore named
  bare), and Schomburg Center (a library) and the Malin hotel. Those two are named
  only in a comment that ends "All those are where I go for quieter vibes. I work
  100% remote so my list is long": a list-level vibe or work theme does not pass
  a non-cafe venue, just as it gives no venue an attribute it does not state
  (rule 3 under "Hedged and whole-list claims").
- Kept or added in doc 18: the Jefferson Market Public Library and the main
  branch NYPL ("I also really enjoy working at ..."); the Center For Fiction,
  whose own comment offers "paying $15 a month to use the Center For Fiction's
  second floor" as one of its picks, a paid seat in the building, which presents
  it as a place to sit and work.
- Kept in doc 29: land to sea, kiki's and c as in charlie. Their pins are bare too,
  but none of the three is a hotel, library, bar, bookstore, bakery or donut shop
  by its name, by the text or as a widely known bar, so the default (a cafe)
  applies (land to sea matches a coffee shop in `cafes`). Task 69 superseded
  kiki's and c as in charlie: both are widely known restaurants, and a bare pin
  under the hook passes neither half of the restaurant rule.

## Venue-only mentions

A guide post often names a venue without saying anything quotable about it. Keep
that venue anyway as a **venue-only** mention (task 55): `"attributes": {}` plus a
mention-level `"evidence"` that quotes the venue's own line. It records that the
document covers the venue, so new cafes and coverage are still found.

```json
{
  "cafe_name": "Hollow Stool",
  "location_hint": "Harlem",
  "borough": "Manhattan",
  "address_hint": null,
  "sentiment": "positive",
  "attributes": {},
  "evidence": "Hollow Stool (Harlem) the pour-over guy is the best"
}
```

The validator keeps the mention only when the line:

- is copied exactly from the body (same case, whole words, at most 300
  characters);
- contains the venue's own name, written with at least one capital letter:
  "Kettle has outlets", "Partners coffee in williamsburg" and "📍KETTLE COFFEE"
  name Kettle, Partners Coffee and Kettle Coffee, while "my kettle broke" does not
  name Kettle (case, accents and punctuation fold, so "Abraco" in the body names
  Abraço). When the line writes the name all lower case ("café mogador was
  packed"), copy `cafe_name` in that casing ("café mogador"), or the line is
  rejected. A cafe's own handle also names the venue (see "A cafe handle may
  name the venue" below);
- is that venue's line: the name nearest to it is the mention's own, and it is
  not a line another venue's mention also quotes unless it names this venue.

So a hook or headline is never a venue line unless it names the venue, not even
for the first pin, and another pin's line is not either. A venue whose line fails is dropped with the
reason in `errors.json`. The top-level `evidence` is only checked when no
attribute is kept; a mention with a kept attribute stores its first attribute
quote as before. Venue-only mentions are counted in `venue_only` in
`stats.json` (and in `valid`), and are matched to cafes like any other mention.

Prefer the venue's fullest line. A kept line still goes to review
(`needs_review`) when it is little more than the name (fewer than three other
words, such as "📍 Abraço (East Village)"), or when `sentiment` is `positive` but
the line is negated ("Never going back to Abraço"): give the sentiment the line
supports. Rejected venue lines are counted in `venue_line_errors` in `stats.json`
and count toward the invalid share of the file, and a document whose attributes
failed but whose venue lines passed is read again.

## Skip documents with no named venue

If a document has no named venue (a caption with only hashtags, a drink photo
with no place, a question nobody answered with a name), write no mentions for it.
Leave the document out of the file, or give it `"mentions": []`. Do not make up a
venue from a neighbourhood or a drink.

## Use the real cafe name

`cafe_name` (stored as `raw_name`) is the venue's real name as the text spells
it: "Blue Kettle", "Hollow Stool Coffee". The matcher links it to a row in
`cafes`, so it must be a name a person could find on a map.

- Never use a generic word or phrase as a name: "this cafe", "the matcha spot",
  "Cafe", "coffee shop in Soho".
- Never use a creator handle, account name or hashtag as a name ("@[user]",
  "#nyccafes"), even when the caption reads as if the account were the venue.
  A handle may still name the venue in the quote (tasks 67 and 70, below), but
  `cafe_name` is always the cafe's real name, never the handle.
- Fix obvious typos only when the intended name is clear. Otherwise copy it as
  written and let the matcher handle it.
- A chain is one name. Put the branch detail in `location_hint` or `address_hint`.
  Chains (Starbucks, Dunkin, Panera, Tim Hortons, Paris Baguette) stay unflagged in
  `cafes.match_exclude`, by owner decision (2026-12-02, task 75): each mention of a
  chain is matched and judged like any cafe.
- Copy the name's casing from the line you quote. When that line writes it all
  lower case ("787 coffee on houston", "café mogador was packed"), write
  `cafe_name` in that same lower case; otherwise its venue line is rejected.
  A line that names the venue only by a cafe handle (tasks 67 and 70,
  `name_from_handle`, below) has no casing to copy: write the cafe's real name
  ("Partners Coffee" for `@partnerscoffee`, "SIMPL" for `@simpl_coffee`).

### A cafe handle may name the venue (tasks 67 and 70)

Instagram and TikTok captions often name the venue only by its own account or
hashtag ("Grabbed a cortado at @partnerscoffee before work", "Matcha break at
@simpl_coffee"). Since task 68 (owner decision 2026-12-02) no handle is scrubbed
from social text. Such a line may be that venue's line when the handle matches a
cafe in the `cafes` list (task 70, `privacy.handle_is_cafe`). The handle is read
this way: drop `@` or `#`, split on `.`, `_`, `-` and camelCase, and allow an
optional leading `the` and one optional trailing `cafe`, `coffee`, `nyc`, `co` or
`us`. The trailing word may be glued on for `cafe`, `coffee` and `nyc`
(`@hungryllamacafe`, `@simplnyc`), but `co` and `us` must be their own word
(`@simpl.co`, `@tenthousand_us`). What is left, joined, must equal a cafe name:

- Write the cafe's real name as `cafe_name` ("Partners Coffee"), not the handle,
  and quote the line with the handle verbatim as `evidence`.
- A multi-word name matches whole or with its trailing venue words
  (`coffee`, `cafe`, `roasters`, `bakery`, `tea`, `co`, `nyc`) dropped one at a
  time while at least two words remain. `@partnerscoffee`, `@partners.coffee`,
  `@PartnersCoffee` and `#conwellcoffeehall` name "Partners Coffee" and "Conwell
  Coffee Hall"; `@rhythmzeronyc` names "Rhythm Zero"; `@hungryllamacafe` names
  "Hungry Llama"; `@lacolombecoffee` names "La Colombe Coffee Roasters";
  `@tenthousand_us` names "Ten Thousand". A several-word name never shrinks to
  one word: `@partners` does not name "Partners Coffee".
- A cafe name's leading "The" is part of the name and is kept: `@thewest`,
  `@thewestnyc` and `@the_west` name "The West", but `@west` and `#west` do not.
  The handle's own leading `the` may drop only where the name has none:
  `@thehungryllama` names "Hungry Llama".
- A one-word cafe name is named only by an `@handle`, never by a `#hashtag`, and
  only by an exact match after the allowances above: `@simpl`, `@simpl_coffee`,
  `@simplnyc` and `@simpl.co` name "SIMPL"; `#simpl`, `@simpler` and
  `@simplcoffeeshop` do not, and `#toast` and `#dripcoffee` never name cafes called
  "Toast" or "Drip". Hashtags are topics; business accounts are handles.
- Rejected: a part of the name (`@partners`), a handle with other words in it
  (`@ilovepartnerscoffee`), a handle made only of the allowances (`@coffee`,
  `@thecoffee`), a scrubbed `@[user]` (older Reddit, blog and review text), the
  joined name without `@` or `#`, and a handle inside a URL
  (`instagram.com/@simpl_coffee`) or glued to more letters.
- The handle must match a cafe of the `cafes` list prepare reads, and the
  mention's `cafe_name` too. Rows flagged in `cafes.match_exclude` (task 71) are left
  out of that list: non-cafes such as ARITZIA, MASTERCARD or Sunoco, and rows whose
  whole name is a generic phrase ("Coffee Shop", "Coffee Time", "WORK CAFE", "The
  Corner"). So `@aritzia`, `#coffeeshop`, `#coffeetime` and `#workcafe` name no
  venue. `not_a_cafe` is only for food-first venues (kinds `restaurant`, `fast_food`,
  `grocery_deli`, task 75) and for venues that could never pass the hotel, bar or
  public-space rules; a hotel, a bar, a food court or atrium, or a museum's cafe
  licence stays unflagged and each mention of it is judged by those rules.
  `@janedoe` or `#janedoe` is not a venue "Jane Doe" unless the list has that cafe;
  another cafe's handle does not name this one.
- The loader stores the handle as written in `match_reasons.name_from_handle`, on
  a venue-only row and on an attributed row whose first quote names the cafe only
  by the handle; `raw_name` and the match come from `cafe_name`. A line that is
  little more than the handle ("@partnerscoffee in Williamsburg", or a hashtag
  cloud such as "#partnerscoffee #nyccoffee #coffeetime", where other hashtags are
  not words) is flagged for review like any name-only line.

### Branch labels in the name

A pin or tag sometimes carries a branch label inside the name ("📍 Blue Kettle
Harlem", "Hollow Stool Astoria"), while the text places the venue somewhere else
("this one is in fort greene", "the best cafe in williamsburg"). When the label
conflicts with the neighbourhood the text states for the venue:

- Keep the label out of `cafe_name`: "Blue Kettle", not "Blue Kettle Harlem".
- Put the neighbourhood the text states in `location_hint`, not the label. The
  label is often the account's own spelling or a brand name, while the sentence
  about the venue is what a reader goes by.
- When the text names both (an SEO line repeats the label's neighbourhood as well),
  prefer the one the text uses for the venue itself ("this nolita cafe", "hard to
  find in nolita, and this one has both") over a topic phrase ("for a laptop
  friendly cafe in soho").
- When the text states no neighbourhood, the label is the only hint: keep it in
  `location_hint`, still out of `cafe_name`.

Documents 9 and 14 (task 60) pin "Frame Cafe Soho" while the captions say "this
nolita cafe" and "hard to find in nolita, and this one has both": `cafe_name`
"Frame Cafe", `location_hint` "Nolita". The upsert never rewrites
`location_hint`, so a re-key like this is a new row and the old one is superseded
by a committed file under `supabase/loads/`.

## Privacy

Reddit, blog and review bodies are scrubbed before you see them (`u/[user]`,
`@[user]`, `[email]`); Instagram and TikTok bodies keep their accounts and lose
only emails (task 68). Keep it that way:

- No usernames, handles or person names in `cafe_name`: it is the venue's real
  name. Handles, hashtags and names may appear in `evidence` quotes as the body
  writes them: names need not be avoided (owner decision 2026-12-02, task 68).
  Only a cafe's own handle names the venue (tasks 67 and 70,
  `name_from_handle`). A quote that crosses a placeholder such as `@[user]` is a
  poor quote.
- A venue named after a person ("Rosa's Bakery") is still a venue name and is
  fine. A commenter or creator named in the text ("my friend Rosa says...") is
  never a venue.
- Never copy text from outside the document body into the file.

## Before you hand in the file

- `vocab_version` is `"v2"`.
- No attribute rests on a hook, a hedge or an inference.
- Hotels, libraries, bars, bookstores, bakeries and donut shops have a mention
  only when their own text presents them for coffee, work or study.
- Public spaces and food halls have a mention only for a cafe or coffee bar inside
  them, or for work with seating described; venues outside NYC have none.
- Every venue in a guide post has a mention; one with nothing quotable is
  venue-only, with its own line as `evidence`. No document without a named venue
  has one.
- `closes` and `open_late` agree.
- Every venue-only `cafe_name` is written in the casing its line uses (or fully
  capitalised as in the line), so lower-case lines are not rejected; a line that
  names the venue only by a cafe handle (tasks 67 and 70, `name_from_handle`)
  gets the cafe's real name instead.
- Run the validator and read every rejection before you load anything.
