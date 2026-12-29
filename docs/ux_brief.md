# UX brief: making the cafe finder great to use (owner request, 2026-12-29)

> Look and layout are now set by [frontend_redesign_v2_brief.md](frontend_redesign_v2_brief.md) (2026-12-29). Ignore "Morning paper" and "warm" below; the journeys and principles still apply.

The owner asked to keep iterating until this is the best front end it can be,
following UI and UX best practice and optimizing for how people actually use it.
This brief is the yardstick for every `nyc-cafe-web` opportunity from now on. It
builds on [frontend_overhaul_brief.md](frontend_overhaul_brief.md) and
`web/DESIGN.md` (direction A, "Morning paper").

## Who and when

A person in New York who wants somewhere to sit and work, usually:

- **On a phone, already out**, deciding where to walk next. One thumb, patchy
  attention, wants an answer in under 30 seconds.
- **At a desk, planning** tomorrow or the weekend, comparing a few options.

## The five journeys

Every change is judged by these. Each must work at 390 px and 1440 px.

1. **"Somewhere to work near me, now."** Open the app, one tap, see the closest
   good options with walking time and whether they are open.
2. **"Quiet cafe with outlets in Williamsburg."** Type or tap a need and a
   place, get ranked results, understand at a glance why each one is listed.
3. **"Is this place any good for working?"** Open a cafe, get the verdict, the
   address, hours and directions within one screen on a phone.
4. **"Nothing matches."** A search with few or no results offers a useful next
   step (nearby neighborhoods, dropping one wish), never a dead end.
5. **"Back to my list."** Back, the browser's Back button and "Back to the
   search" return to the same results, scroll position and filters.

## Principles

- **Answer first.** The most useful fact leads: verdict, distance, open now.
  Unknowns are grouped in one quiet line, not repeated per attribute.
- **Tap before type.** Common needs (Wi-Fi, outlets, quiet, near me, open now)
  are one-tap chips; typing is optional.
- **Recognition over recall.** Show neighborhoods, not ZIP codes; readable
  names and addresses (no ALL CAPS from source data).
- **Obvious affordances.** Anything that opens something looks and behaves
  like it: whole cards are links, with hover and visible focus; tap targets at
  least 44 px.
- **Variety and trust.** Curated lists do not repeat a chain; every claim is
  honest about what is not known.
- **Use the space.** On desktop, results sit beside a map; on a phone, the map
  is one tap away, not in the way.
- **Visitor language.** Public pages never show owner or developer words
  ("read-only viewer", "fixture", "conflicts", row counts).
- **Fast and steady.** No layout shift, a skeleton while loading, interaction
  under 100 ms; Lighthouse performance and accessibility 90 or more on the home
  and cafe pages. WCAG 2.2 AA throughout.
- **Respect the visitor.** Location is asked for only on "near me", never
  stored; nothing tracks them.

## Walkthrough of 2026-12-29 (main at de9bb41, fixture data)

What a first-time visitor runs into today, most important first:

1. The public header links to owner pages (Cafes, Conflicts, Explore, Map), and
   the footer says "A read-only viewer of the NYC cafe data" with a FIXTURE
   badge. Visitors see internal tooling.
2. The home page needs typing to do anything; there are no tappable needs.
   Three example searches are plain links.
3. "Good places to start" repeats chains (787 Coffee three times, Devocion
   twice) and only says which borough each is in.
4. Cards are tall and sparse: about 3 cafes per phone screen; a card's name does
   not look clickable; "No info on noise", "No info on outlets" repeat on every
   card; names and addresses are often ALL CAPS.
5. Desktop uses a narrow centre column with no map, leaving most of a 1440 px
   screen empty.
6. "6 cafes in Williamsburg, no cafe here is confirmed as quiet" offers no next
   step (nearby neighborhoods, drop "quiet").
7. The cafe page on a phone: "No info yet on working here" directly under a
   Wi-Fi tag; address shown as "Manhattan 10016" rather than a neighborhood; no
   directions button; the map's credit line covers the map.
8. Home results page with "Page 1 of 3 / Next" instead of loading more in place.

Already planned or accepted elsewhere: tidy names (100), directions (104),
nearby suggestions (106), near me and open now (88), owner area split (89).
