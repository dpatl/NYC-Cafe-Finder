# Front end redesign v2: map first, Apple Maps clean (owner interview, 2026-12-29)

The owner finds the current UI "horrible". This brief replaces the look and
the home page of [frontend_overhaul_brief.md](frontend_overhaul_brief.md)
(direction A "Morning paper" and the search-first home). What still holds from
it: one app with a public side and an owner area under `/admin`, local only for
now, verdict only on the public side, smart keyword search with no AI, hours and
photos from free sources. The journeys and principles in
[ux_brief.md](ux_brief.md) still apply, except where they say "warm" or
"Morning paper".

## What is wrong today (owner's words, picked from a list)

- Looks dated and boring.
- Feels like a database: ALL-CAPS names, addresses, boxes in a list, no
  personality.
- Awkward to use: typing to search, page links, tall cards, too much scrolling.

## Decisions

- **Feel: Apple Maps / Things.** Very clean and quiet: lots of white space,
  crisp sans type (the system font stack, e.g. -apple-system / SF Pro, Inter as
  the web fallback), one accent color, soft rounded sheets, subtle shadows,
  smooth motion. No serif, no newspaper rules, no boxed tag soup.
- **Theme: light by default, with dark mode** that follows the device setting.
  Both designed, both meeting WCAG 2.2 AA contrast.
- **Accent: the factory proposes** 2-3 options on the real screens in the
  mockups; the owner picks.
- **First screen: a map of nearby cafes.** Full-bleed map with pins. A search
  bar floats on top of the map. On a phone the list lives in a bottom sheet
  (peek, half, full); on desktop it is a left side panel beside the map.
  Panning or zooming the map updates the list to what is in view.
- **Filtering: search bar plus a row of tappable chips** (Wi-Fi, Outlets, Quiet,
  Open now, and Near me). The keyword search stays and sets the same chips.
- **At a glance, on every list row and pin popover:** the cafe name in normal
  title case, its **neighborhood** (not the street address), and **small icons
  for Wi-Fi, outlets and quiet: shown filled when confirmed, hidden when
  unknown.** No "No info on..." text anywhere in the list.
- **Cafe detail: a sheet over the map,** like Apple Maps: slides up on a phone,
  a panel on desktop, the map stays visible with the cafe centred. It has its
  own URL so it can be shared and the Back button closes it. It holds the
  verdict, neighborhood and address, hours when known, website, and directions.
- **Photos: nice to have.** Shown on the cafe sheet (and as a small thumbnail in
  the row) when there is one; the design must look complete without.
- **Approval: static mockups first.** Images of 2-3 options at phone (390 px)
  and desktop (1440 px), light and dark, of: the map home with the list, the
  map home with chips active, and the cafe sheet. The owner picks before any
  page is rebuilt.
- **Old design: replace everything.** The map-first app replaces the public side
  entirely (the search-first home, the result cards, the public cafe page).
  The owner pages get the same clean look afterwards.

## Later decisions

- **2026-12-29, mockup pick: option B "Floating cards"** with its green accent
  (see `web/design/v2-mockups/README.md`).
- **2026-12-29, public side shows the score and the summary.** "Verdict only"
  now means: verdict icons, the 1-10 score and the summary. Mention counts,
  quotes, sources and the mentions timeline stay in the owner area.

## Order of work

1. Static mockups: 2-3 options, accent colors, light and dark, phone and desktop.
   Owner picks.
2. Design system v2: tokens (light and dark), type, icons, sheets, chips, from
   the chosen mockup. Replaces `web/DESIGN.md` direction A.
3. Map-first home: map, floating search bar, chips, bottom sheet / side panel
   list synced to the map.
4. Cafe sheet with its own URL.
5. Owner pages in the new look.

Then near me and open now (opportunity 88), tidy names (100), and the standing UX
quality bar (112), judged against this brief.

## Set aside

Opportunities and tasks that polish the Morning paper search page and public
cafe page are set aside as superseded (2026-12-29): 104, 106, 109, 111, 114,
115, 118. Their useful ideas (directions link, nearby suggestions when a cafe
has no details, verdicts in the map preview, few-results suggestions, Back
returns to the same list) are folded into steps 3 and 4 above.
