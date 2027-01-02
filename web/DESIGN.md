# Design

The look is redesign v2, option B "Floating cards", picked by the owner on
2026-12-29 from the [v2 mockups](design/v2-mockups/): a green accent, a system
sans-serif, and each cafe on a card of its own, in a light and a dark theme.
The tokens (colours, fonts, type scale, radius, shadows, motion) are in
`src/app/globals.css`, and `/admin/design` shows them with every shared part.
What a real browser showed, against the mockups, is recorded in
[`design/v2/`](design/v2/).
The same check of the home, with its known gaps, is in
[`design/v2-home/`](design/v2-home/).
Page layouts are not v2 yet: the sections below about them describe the app as
it is until the later steps replace them.

## How tokens work

Tokens are CSS variables in `src/app/globals.css`, wired into Tailwind in the
`@theme inline` block of the same file. The first `:root` holds the light
theme. A `@media (prefers-color-scheme: dark)` block sets the same colour names
again for the dark theme: the device decides, and there is no switch.
Components use the resulting classes (`bg-primary`, `text-muted-foreground`,
`rounded-lg`) and never a literal colour, so they follow the theme without any
`dark:` class. Tailwind's built-in palette is switched off (`--color-*:
initial`), so `bg-red-500` or `text-white` produce nothing, and
`tests/design-tokens.test.ts` fails on any hard-coded colour in
`src/components` or `src/app/**/*.tsx`.

## Colours

Each surface colour has a `-foreground` partner for text placed on it. The
values are those of option B in
[`b.css`](design/v2-mockups/b.css), in light and in dark; `popover` is the card
pair, `accent` the secondary pair, `success` the primary pair, and the
destructive and warning pairs are the app's own. In both themes text on its
surface has a contrast of at least 4.5, and `--input` and `--ring` at least 3 on
the page and on cards.

| Token                                       | Class example    | Use                                        |
| ------------------------------------------- | ---------------- | ------------------------------------------ |
| `--background`, `--foreground`              | `bg-background`  | Page (tinted ground) and text              |
| `--card`, `--card-foreground`               | `bg-card`        | Cards                                      |
| `--popover`, `--popover-foreground`         | `bg-popover`     | Menus                                      |
| `--primary`, `--primary-foreground`         | `bg-primary`     | Main action, active tab (green)            |
| `--secondary`, `--secondary-foreground`     | `bg-secondary`   | Secondary action (pale green)              |
| `--accent`, `--accent-foreground`           | `bg-accent`      | Hover, selected states, bars               |
| `--muted`, `--muted-foreground`             | `bg-muted`       | Quiet surfaces and secondary text          |
| `--destructive`, `--destructive-foreground` | `bg-destructive` | Errors and negative marks (red)            |
| `--warning`, `--warning-foreground`         | `bg-warning`     | Conflict flags (amber)                     |
| `--success`, `--success-foreground`         | `bg-success`     | Confirmed marks (green)                    |
| `--border`                                  | `border-border`  | Thin rules and card edges                  |
| `--input`                                   | `border-input`   | Outlines of controls, the sheet's grab bar |
| `--ring`                                    | `ring-ring`      | Keyboard focus ring                        |

`--border` is a quiet rule, too light to be the only sign of a control: a control
is outlined with `--input`.

## Type scale

One stack for headings and text: the device's system font, with **Inter** (400,
500, 600 and 700) where there is none: `-apple-system, BlinkMacSystemFont,
"Inter", "Segoe UI", sans-serif`. Inter is served by the app itself from
`src/app/fonts/` (no other host). `h1` and `h2` use the stack at weight 700 with
letter spacing -0.02em, without any class. Smaller headings have the 600
weight.

Ids and raw values use the device's monospace font (`font-mono`).

| Class       | Size      | Line height | Use                         |
| ----------- | --------- | ----------- | --------------------------- |
| `text-xs`   | 0.75rem   | 1rem        | Badges, labels              |
| `text-sm`   | 0.8125rem | 1.125rem    | Tables, controls            |
| `text-base` | 0.9375rem | 1.3125rem   | Body text                   |
| `text-md`   | 1rem      | 1.375rem    | Cafe names, text inputs     |
| `text-lg`   | 1.0625rem | 1.4375rem   | Card titles                 |
| `text-xl`   | 1.25rem   | 1.5rem      | Product name, section heads |
| `text-2xl`  | 1.5rem    | 1.875rem    | Page heading (`h1`)         |
| `text-3xl`  | 1.75rem   | 2.125rem    | Big numbers                 |

Strong text, controls and badges use the 600 weight. A text input is `text-md`
(16px), so that a phone does not zoom in when it takes the focus.

## Spacing

One unit, `--spacing` = 0.25rem; every `p-*`, `m-*` and `gap-*` step is a
multiple of it. Use 2 (inside controls), 4 (between related items), 6 (card and
page padding) and 8 (between sections). Page content sits in
`mx-auto max-w-7xl`, with side padding `px-4` on phones and `sm:px-6`.

## Radius

Corners are round. Each step has one size, and pills use `rounded-full`.

| Class          | Size        | Use                                     |
| -------------- | ----------- | --------------------------------------- |
| `rounded-sm`   | 8px         | Small chips of text, focused text links |
| `rounded-md`   | 12px        | Menu items, inner boxes                 |
| `rounded-lg`   | 16px        | Thumbnails, menus, table boxes          |
| `rounded-xl`   | 20px        | Cards and rows                          |
| `rounded-2xl`  | 28px        | The side sheet on a desktop             |
| `rounded-3xl`  | 30px        | The bottom sheet on a phone             |
| `rounded-full` | fully round | Buttons, badges, inputs, selects, tabs  |

There are two shadows, both from the mockups. `shadow-float` lifts what floats
over the page (menus, and later the search bar and map buttons).
`shadow-sheet` casts upwards, for a sheet fixed to the bottom edge; the floating
sheet stands clear of the edges and uses `shadow-float`. Cards have neither.

## Motion

Colour and press changes take 150ms and a moving sheet takes 250ms
(`--duration-sheet`), both on the curve `cubic-bezier(0.32, 0.72, 0, 1)`
(`ease-standard`). A transition class gets the 150ms and the curve by itself.
With `prefers-reduced-motion: reduce`, transitions and animations are cut to
0.01ms, animations run once, and scrolling is not smooth.

## Component rules

- Use the primitives in `src/components/ui/` (button, badge, table, input,
  select, native-select, card, tabs, chip, fact-icon, score, cafe-row) before
  writing new markup. Filter menus
  use `NativeSelect` (a browser `<select>`); `Select` is for custom content. Add further shadcn/ui
  components there and restyle them to token classes.
- Colours come from tokens only: no hex, no literal `rgb()`/`hsl()`/`oklch()`,
  no Tailwind palette class, no inline colour styles.
- Buttons, badges, inputs, select triggers and tab triggers are pills. A Button
  of size `touch` is 46px high with 16px text, for the main actions on a phone.
- A `Card` has 20px corners and the `bg-card` surface, which sets it off from
  the tinted page. It has no visible edge or shadow: its 1px border is
  transparent.
- A card outlined in a status colour (`border-success`, `border-warning`) shows
  a 1px outline in that colour on all four sides.
- A box with round corners around a table clips it (`overflow-hidden`), so a
  hovered row does not stick out of a corner.
- Menus use `shadow-float`.
- The header, footer and row list are divided by 1px `border-border` rules.
- Headings are bold and slightly tight (see Type scale).
- One primary action (`bg-primary`) per view; everything else is `secondary`,
  `outline` or `ghost`.
- Every interactive element shows `focus-visible:ring-2 focus-visible:ring-ring`,
  which follows the element's corners and is drawn together with any shadow.
  Filled buttons and tab triggers add a 2px `ring-offset` in a surface token, so
  the green ring stays apart from a green fill.
- Filled buttons and badges have no visible edge; `outline` ones are edged in
  `--input`.
- Status is never colour alone: a badge always carries a text label.
- A mark that is null is shown, not left blank: a dashed, muted badge reading
  "not set". Set marks are filled (`accent` for a category, `success` for work
  friendly, `destructive` for a match exclusion). Search results are the
  exception: a null work friendly mark is not mentioned.
- A fact a source did not give (date, creator, sentiment, source link, score)
  is said in words in `text-muted-foreground` ("no date", "no usable source
  link", "not recorded"), never left blank or shown as a dash.
- A link that leaves the viewer opens in a new tab, carries the external-link
  icon and `rel="noopener noreferrer"`, and is only made from an `http` or
  `https` address.
- Parts that sit side by side are also separated as text (a space between
  them), so copied text and screen readers do not run words together.
- `Chip` is a toggle filter: a 36px pill with 13.5px text on `bg-card` with
  `shadow-float`; on, `bg-primary`, the 600 weight and a check mark, so the
  state is not shown by colour alone. An invisible extension makes its tap area
  44px high without widening it, so leave at least 8px between wrapped lines of
  chips. It is a `<button aria-pressed>`; the caller owns the state. With
  `asChild` it is its link instead, which says it is on with `aria-current`.
- `FactIcon` draws one confirmed fact, "Wi-Fi", "Outlets" or "Quiet" (a moon),
  as a filled `--primary` disc: 22px in a row, 28px in the cafe sheet.
  `FactIcons` draws those given, in that order; an unknown fact is neither drawn
  nor worded.
- `Score` is "8/10" in a `bg-secondary` tile, read as "Score 8 out of 10". For
  anything but a whole number from 1 to 10 it draws nothing. It computes no
  score.
- `CafeRow` is a 20px card at least 84px high, all of it one link: the name
  (`text-md`, 600, as given, wrapping), the area, a one-line summary, the fact
  icons, the score and a 64px picture with 16px corners. A part it is not given
  leaves no gap, and a picture that does not load goes away. The selected row
  has `aria-current` on its link and a ring; keyboard focus draws a ring, a
  thicker one on a selected row. It shows no mention count, quote or source.
- The app shell (`src/app/layout.tsx`, `src/components/shell/`) owns the
  header, nav and footer; pages render only their own content, starting with
  one `h1`. The map home `/` and an open cafe, `/cafes/<id>`, have none of the
  three (`isMapPath`). Public pages have only the product name in the header, and a footer
  with one line in visitor words and a quiet "Owner" link to `/cafes`. Owner
  pages (`isOwnerPath` in `src/lib/site.ts`) have the nav and no footer link:
  under `sm` the product name and the nav are two centred rows, from `sm` up one
  row, the nav never wraps, the current section is a filled pill (`bg-secondary`
  with a `--primary` edge, as the fill alone is faint on the page), and the footer
  says what the site is and where the data came from. Every shell link is at
  least 44px high, and the footer is pushed to the bottom of the window on short
  pages.

### Maps

`components/map/public-map.tsx`, MapLibre on OpenFreeMap's styles (free, no
key): `liberty` in the light theme and `dark` in the dark one. The device
decides; an open map changes style with it and keeps its camera, cafes and
selection. A single cafe is a 28px `--card` disc with a `--primary` ring and
cup, as in b-home. The selected cafe is a larger (36px) `--primary` pin with a
`--card` ring and a `--primary-foreground` cup, drawn from its own source above
everything, so it shows also while its neighbours, or it, are in a cluster. Both
are images painted from the tokens (no image file); where that fails they are
plain circles. A cluster is a `--primary` disc with its count in
`--primary-foreground`. A lone pin is tappable over 44px; where tap areas
overlap, the pin under the finger wins. MapLibre's own CSS is light only, so
the credit and the "use Ctrl + scroll" hint take the tokens. The canvas
shows the keyboard's focus with a 2px `--ring` line inside its own edge.

With `focusSelected` (the home passes it, `/map` does not) an open cafe stands
out, as in b-cafe. A see-through `--primary` ring (68px, 20% opacity) lies under
its pin, and its display name is under the pin in the map's Noto Sans,
`--foreground` with a `--card` outline, wrapped and always drawn; a label of the
base map under it gives way.
The other single cafes become small dots, about 18px, a `--card` disc with a
`--primary` ring and centre; their tap area stays 44px and clusters do not
change. Closing brings the normal pins back. The name has a source of its own,
so the pin shows also if the font does not load.

For a map-first page the component takes, all optional:

- `fullScreen`: the map fills its container, with no border, corners, minimum
  height or count note. The credit lies on the map at the bottom right of the
  uncovered part. From 900px it is a `--background` strip. Below that it is
  folded into MapLibre's 24px "i" button ("Toggle attribution"), 10px from the
  corner, so that it hides no pins: a tap shows at most two lines of it over the
  map (ours first, the rest scrolls), another closes it, as does a drag. `onView`
  gives the box under the button as `hidden`, and the home counts no cafe there
  as in view.
- `opening`: the centre and zoom the map starts at, instead of fitting the
  cafes.
- `padding`: the px covered on each side by a search bar, sheet or panel.
  Changing it never moves the map.
- `onView`: called with the box and zoom of the uncovered part when the map has
  loaded, after each move or zoom, and when `padding` changes.
- `camera`: a `key` with `bounds` (at most zoom 15), or with `center` and `zoom`.
  Each new key moves the map once, into the uncovered part, without animation
  under reduced motion.

### Search bar and notes

- **Search bar** (`components/home/search-bar.tsx`). A 52px `bg-card` pill with
  `shadow-float`, floating on the map: a magnifier, the box (a GET form to `/`,
  field `q`) and, when the box holds text, a 44px clear control named "Clear
  search". The pill takes the focus ring.
- **Notes** (`components/search/search-notes.tsx`). At the top of the list, at
  most one line of `text-muted-foreground` for each: name words that were left
  out, and negated words. "Open now" has its own line about the
  missing hours, drawn by the list.
- **Chip row** (`components/home/chip-row.tsx`). `Chip` buttons, 8px apart, in
  one row that scrolls sideways with no visible scrollbar; padding keeps shadows
  and focus rings whole, and a chip focused by keyboard scrolls into view (a tap
  never moves the row). Below `wide` it is under the search bar, from 900px right of it. Extra chips of the typed
  search come first, pressed, named "<label>, remove". Hidden without scripts
  (`scripting: none`).
- **Near me** is the fifth and last chip. It is on while the map is centered on
  the visitor, but off after a failed request until one succeeds. While it waits
  it reads "Locating…" with `aria-busy` and `aria-disabled` (not `disabled`, so
  it keeps the focus).
- **You are here dot.** An HTML marker: a 20px `--foreground` disc with a 3px
  `--card` edge and an 8px halo. It has no cup and no number, so its shape tells it
  from a pin and a cluster. Named "Your location"; taps go through to the map.
- **Location line** (`components/home/location-line.tsx`). A polite status region
  under the chip row, always there. A failure is one line on a `bg-card` box with
  `shadow-float`; "Finding your location…" and "The map is centered on your
  location." are for screen readers only. A chip or a search takes a failure away;
  "Clear all" leaves the line.

## Photography

No cafe has a photo yet. When one is added:

- **Crop.** The top of the cafe's sheet, 8px in from its edges with 23px
  corners, 150px high on a phone and 212px in the panel. The photo fills that
  frame (`object-cover`), centred; never stretched.
- **Credit.** A visible caption names the photographer and the licence, and links
  to the source: a small muted "Photo: <credit>" link under the photo.
- **Licence.** Only free-licensed images may be committed: public domain, CC0,
  CC BY, CC BY-SA, or the owner's own.
- **Shown by link.** A cafe's own website share image may be shown by linking to
  it, hotlinked from the cafe's site, only while the app runs locally. Such an
  image is never downloaded, stored or committed. Revisit this rule before the
  site goes public.
- **No photo.** A cafe with no photo, or one whose photo fails to load, gets a
  layout that looks finished without one: the name leads in large bold type. No
  broken image, no grey box and no "no photo" text.

## Floating sheet

`Sheet` (`components/ui/sheet.tsx`) holds the list and the cafe over the map.
It is a region with its own label, not a modal: no backdrop and no focus trap,
and the rest of the page stays usable. It has a `header` and content, a surface
(`background` for the list, `card` for a cafe) and, when given `onClose`, a
round Close button, 32px drawn with a 44px tap area; given `closeHref` instead,
Close is a link, which works without scripts. With `fitContent`, `half` is only
as high as the header and content, at most `halfHeight` (the cafe's: 602px), and
`onRestReach` says how far the resting sheet reaches, for the map (with
`reachAtFull`, at full too: the reach of half, which full covers).

Below 900px (the `wide` breakpoint) it floats 8px from the left, right and
bottom edges, or the phone's safe area where that is more, with 30px corners and
`shadow-float`. The page keeps its position (`position`, `onPositionChange`):

A part of the header marked `data-slot="sheet-cover"` (the cafe's photo) starts
at the top of the sheet, with the grab bar (ringed in `--card`) and Close on top
of it. Focused there, the grab button is filled with `--card`, so that its ring
shows on any picture. Peek hides the cover and measures its height without it.

- **peek**: the grab bar and header only; the content takes no focus. 96px tall,
  or as tall as the grab bar and header where those need more, on top of the gap
  under it, so the safe area cuts nothing off. It has that height from the first
  paint, without growing into it: CSS gives it until the scripts run, then the
  sheet measures the header.
- **half**: the top edge 478px above the bottom (`halfHeight` changes it), never
  below peek or above full.
- **full**: up to 10px below the top of the window.

Dragging the grab bar or header follows the finger and settles on the nearest
position; a quick flick goes one position on. Scrolling the content never moves
the sheet, and a link that Tab scrolls into view stops 6px from the edge, so its
focus ring is whole. The scrolling part starts 4px up, under the header's bottom
padding (`-mt-1 pt-1`), so that the ring of a button first in it (a cafe without
a summary) is whole too, and nothing moves. The 36 by 5px grab bar is a button:
Enter or Space goes to
the next position (full back to peek), and the Up and Down arrows move one.
The grab bar is `--input` (`bg-input`), not the mockups' `--border`: it is the
only sign that the sheet moves, so it needs a contrast of at least 3 with the
sheet on both surfaces.

From 900px it is a panel 408px wide, 20px from the left and bottom, with 28px
corners, no grab bar and no positions. `top` sets where it starts (84px under
the search bar, 20px for a cafe). It is as tall as its content, up to the space
there is, and then the content scrolls.

Height changes take 250ms (`--duration-sheet`); with reduced motion it does not
move but jumps.

In dark, the sheet with the `background` surface has a 1px `--input` ring around
it, at both widths: the dark map and page are about its own colour, and no shadow
is dark enough to show its edge. It is a ring, not a border, so it takes no room.
Light has the shadow only. The `card` surface has no ring.

The cafe's sheet was last checked in a browser on 2026-12-31:
[design/v2-cafe/](design/v2-cafe/README.md).

## Shell and widths

Designed at 390px (phone) and 1440px (desktop), with neither treated as the
afterthought. No page scrolls in the horizontal direction at either width: rows
wrap, and a wide table scrolls inside its own box. Page content sits in one
centred column (see Spacing).

## Page layouts

- **Home (`/`).** A full-screen map with no shell (`isMapPath` in
  `src/lib/site.ts`): the page does not scroll, and the one `h1` is visually
  hidden. The search bar floats on the map: below `wide` 12px from the top and
  10px from the sides; from `wide` (900px) 408px wide, 20px from the top and
  left. The list is in the `Sheet`: it opens at half on a phone, and from `wide`
  it is the left panel starting 84px from the top. A row of filter chips (see
  "Chip row") stands under the bar, or right of it from 900px. With nothing on
  the header says "Cafes nearby" and "N in view" ("N cafes" until the map has
  said what it shows); with a filter or a search on it says "N matches" (in
  view) and, muted, what is on ("Wi-Fi and outlets"). With only "Open now" on
  nothing is filtered, and the header stays as with nothing on. It is one polite
  live region and fits the peek. A list filtered by a wish starts with one muted
  line: only confirmed cafes are shown, others may have it too. The list is the matches in the uncovered part of the
  map, best first; a full sheet keeps the list it had. Under the header: the
  search notes, one muted line for each wish no match is confirmed for, 30 rows
  (`CafeRow`, 8px apart, 10px from the sides so that rings are whole), a "Show
  30 more" button (`secondary`, `touch`) when there are more, and a quiet
  "Owner" link. When a search matches cafes without coordinates, a muted line
  says how many are not on the map, with a button that shows and hides them.
  With a filter on and at most 2 cafes in view, ways to more follow the rows,
  centred and 8px apart: "Show the nearest N" (the primary button, `touch`,
  first), then up to 3 "Drop Wi-Fi (12)" buttons (`secondary`, `touch`; long
  names wrap). With none in view the text is "No matches here."; with no match
  anywhere it is "No cafes match this search." and the drops are followed by a
  quiet "Clear all" link (44px high). With no filter on and no cafe in view it
  is "No cafes here." and the primary button "Back to New York cafes". Each
  button moves focus to the list heading. Other cafes start the list at its
  top; otherwise focus stays where it is, and goes to the heading only when the
  focused row or button leaves. The map keeps the part under the bar and the
  sheet or panel out of its fits, and on a phone the part under the chip row
  too: 116px from the top, less (down to 64px) where the half sheet leaves under
  24px below the chips. When the data fails, the plain message stands alone on
  the page.
- **Public cafe sheet (`/cafes/<id>`).** The home's map stays, and a `Sheet`
  (`surface="card"`, with Close) takes the place of the list; the search bar and
  chips are hidden. Below `wide` it opens at half, as high as its content needs
  and at most 602px reach; from 900px (`wide`) it is the 408px panel, 20px from
  the top. At the top is a photo when there is one (150px high, 212px from
  `wide`, `object-cover`), with Close on it and its "Photo: <credit>" link under
  it. Then the header, the `h1` (`text-2xl`, never cut off) and the muted area;
  only these show at peek. A `Score` would stand beside the name; none is passed.
  Under the header, 16px apart and 20px from the sides: the summary as one
  paragraph without a heading; "Directions" (primary) and "Website"
  (`secondary`) side by side, `touch` size, Directions at full width without a
  website; "What people like", "What people complain about" and "Good to know"
  (`h2`), each rows grouped on `bg-muted`, divided by rules. A liked Wi-Fi,
  outlets or quiet has its `FactIcon`, another like a `--primary` check, a
  complaint a muted dash, so they differ by more than colour; a fact under
  "Good to know" has its `FactIcon` when confirmed and a neutral dot otherwise.
  Then one muted line when it applies, "Not enough info yet for a summary." with
  facts, or "Not enough info yet to say what it is like to work here." without;
  "Hours" (`h2`) as a plain list; for a cafe without work facts,
  "Work-friendly cafes nearby" (`h2`) over up to three `CafeRow`s with area and
  distance on the second line, each a card of its own, 8px apart, set off by a
  `--border` edge and `shadow-float` because the sheet has the card's colour (a
  row replaces the history entry); "Address" (`h2`) with a pin icon, the line and
  a small "Open in Apple Maps" link. A part with nothing to show is left out with
  its heading: no stand-in. The map puts the cafe in the middle of what the sheet
  leaves uncovered. Designed for the sparse cafe first.
  Opening a cafe from the list adds a history entry and another cafe opened from
  it replaces that entry. Back and Close restore the list as it was: rows,
  scroll, sheet position and map; after a direct link or a reload Close goes to
  `/` and the map stays. Between cafes the sheet keeps its height (peek becomes
  half) and starts at the top. Escape closes the cafe from the sheet or the map,
  unless a menu or text field uses it. Opening moves the focus to the `h1`
  (not on a direct link); after Close or Back it is on the cafe's row, else on
  the list's heading, never on the page body. The `h1` shows a focus ring for the
  keyboard.
- **Cafe detail (`/admin/cafes/<id>`).** Top to bottom: a link back to the list, the
  `h1` (cafe name) with the address under it, one card with the three marks in
  columns (each mark's note beside or under its badge), then sections headed
  by an `h2`: "Why work friendly" (one card with a `border-success` outline,
  so it reads apart from the rest), "Other attributes" (one card per attribute
  key, two columns on wide screens) and "Mentions" (one card per mention, with
  its candidates table). A quote is a `blockquote` with a left rule; its value
  sits in a small outlined `font-mono` chip next to the attribute name.
- **Conflicts panel (on `/admin/cafes/<id>`).** Between the marks card and "Why
  work friendly", only when the cafe has a conflict: an `h2` "Conflicts", then
  one card per attribute in dispute and one "Identity doubt" card, all with a
  `border-warning` outline. The values of a disagreement sit side by side in
  outlined boxes; a "Newer" (`accent`) or "Older" (`outline`) badge leads the
  box, and a value with no date gets a dashed, muted "Undated" badge.
- **Conflicts (`/conflicts`).** The `h1`, then the three kinds as a tab list
  (each tab a link, the open one `bg-primary`, its count in `font-mono`), the
  open tab's lists, and "How conflicts are decided" last, on every tab. A
  conflict badge is `warning` everywhere.
- **Explore (`/explore`).** The `h1`, the controls (the row set as two links
  in a tab-list frame, the current one `bg-primary`; a "Group by" menu; one
  row of checkboxes per field with its name to the left), one card holding
  the chart under an `h2` such as "Mentions by attribute", then the rows
  behind the chosen bar under an `h2` "<value>: N rows". With a bar chosen,
  the chart title is followed by an underlined bold link "<value>: N rows
  below" (text, not a heading) to that `h2`. Changing a control never scrolls
  the page; choosing a bar scrolls to the rows, and the focus moves to their
  heading only when it is on a bar link (a newly chosen bar).

## Charts

- Chart colours are the same tokens, given to the chart library as CSS
  variables (`fill="var(--accent)"`), never as literal colours.
- A bar is `--accent` with an `--input` outline; the chosen bar is
  `--primary`, and its row also gets an `--input` outline and a heavier (600,
  against 400) label, so the choice is not shown by colour alone.
- A bucket that stands for "no value" (`(none)`, `(unmatched)`) is `--muted`
  with a dashed `--muted-foreground` outline and a muted italic label, listed
  after the real values; a line under the chart says what dashed means.
- Every bar carries its count as text beside it (`font-mono`, `--foreground`),
  so there is no value axis, grid or tooltip. Labels are HTML beside the plot,
  cut with an ellipsis when long (the full text is the row's `title`).
- Horizontal bars are 32px a row; the chart's height follows the bar count.
