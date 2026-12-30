# Design

The look is redesign v2, option B "Floating cards", picked by the owner on
2026-12-29 from the [v2 mockups](design/v2-mockups/): a green accent, a system
sans-serif, and each cafe on a card of its own, in a light and a dark theme.
The tokens (colours, fonts, type scale, radius, shadows, motion) are in
`src/app/globals.css`, and `/admin/design` shows them with every shared part.
What a real browser showed, against the mockups, is recorded in
[`design/v2/`](design/v2/).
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

| Token                                       | Class example    | Use                               |
| ------------------------------------------- | ---------------- | --------------------------------- |
| `--background`, `--foreground`              | `bg-background`  | Page (tinted ground) and text     |
| `--card`, `--card-foreground`               | `bg-card`        | Cards                             |
| `--popover`, `--popover-foreground`         | `bg-popover`     | Menus                             |
| `--primary`, `--primary-foreground`         | `bg-primary`     | Main action, active tab (green)   |
| `--secondary`, `--secondary-foreground`     | `bg-secondary`   | Secondary action (pale green)     |
| `--accent`, `--accent-foreground`           | `bg-accent`      | Hover, selected states, bars      |
| `--muted`, `--muted-foreground`             | `bg-muted`       | Quiet surfaces and secondary text |
| `--destructive`, `--destructive-foreground` | `bg-destructive` | Errors and negative marks (red)   |
| `--warning`, `--warning-foreground`         | `bg-warning`     | Conflict flags (amber)            |
| `--success`, `--success-foreground`         | `bg-success`     | Confirmed marks (green)           |
| `--border`                                  | `border-border`  | Thin rules and card edges         |
| `--input`                                   | `border-input`   | Outlines of controls              |
| `--ring`                                    | `ring-ring`      | Keyboard focus ring               |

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
  one `h1`. Public pages have only the product name in the header, and a footer
  with one line in visitor words and a quiet "Owner" link to `/cafes`. Owner
  pages (`isOwnerPath` in `src/lib/site.ts`) have the nav and no footer link:
  under `sm` the product name and the nav are two centred rows, from `sm` up one
  row, the nav never wraps, the current section is a filled pill (`bg-secondary`
  with a `--primary` edge, as the fill alone is faint on the page), and the footer
  says what the site is and where the data came from. Every shell link is at
  least 44px high, and the footer is pushed to the bottom of the window on short
  pages.

### Search chips and results

The components are in `src/components/search/`, all server components.

- **Chips.** A wrapping list labelled "Your filters". Each chip is an `outline`
  button that is a link to the search without it: its label and an X icon,
  named "Remove <label>", at least 44px high. "Near me" and "Open now" do not
  change the results yet, so their chips are `muted` with a dashed edge. The
  name chip is there only when the name words narrowed the results. No chips,
  no list.
- **Notes.** At most one line of `text-muted-foreground` for each: name words
  that were left out, "Near me" and "Open now" (one shared line when both),
  and negated words.
- **Result card** (cafes with evidence or marked work friendly). A `Card`: the
  name as an `h3` link, the place line (neighborhood and address), then the
  badges: "Work friendly" (`success`, only when that is true) and the known
  verdicts, the wishes asked for first, in the order asked; then one muted line
  naming the wishes asked for that are unknown ("No info on noise or outlets").
  With no wish asked and nothing known, one muted sentence says there are no
  details yet. Padding 3, gaps 1, so five results fit a phone screen.
- **Result row** (the other cafes). No card, a 1px `border-border` rule below:
  name link (bold, not a heading) and the place line (neighborhood and
  address), side by side where they fit; then any known verdicts and the same
  line of unknown wishes.
- **Place line.** One muted line, cut at its end with an ellipsis: the
  neighborhood (one named in the search first), else the borough, then " · "
  and the address. With nothing known there is no line.
- **The whole result is the link.** Each card and row holds one link, the cafe
  name, always underlined; its `::after` covers the card or row, which changes
  to `accent` on hover, takes the focus ring and is at least 44px high.
- **Verdicts** are words, never colour alone: yes is a `success` badge, partly
  and "Reports vary on ..." `outline`, no `secondary`, unknown plain muted
  text. No quotes, sources, counts, scores, conflicts or photos.
- Cards and rows stack; there is no table. Names wrap anywhere they must.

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
the credit and the "use Ctrl + scroll" hint take the tokens.

For a map-first page the component takes, all optional:

- `fullScreen`: the map fills its container, with no border, corners, minimum
  height or count note. The credit is a `--background` strip on the map, at the
  bottom right of the uncovered part.
- `opening`: the centre and zoom the map starts at, instead of fitting the
  cafes.
- `padding`: the px covered on each side by a search bar, sheet or panel.
  Changing it never moves the map.
- `onView`: called with the box and zoom of the uncovered part when the map has
  loaded, after each move or zoom, and when `padding` changes.
- `camera`: a `key` with `bounds` (at most zoom 15), or with `center` and `zoom`.
  Each new key moves the map once, into the uncovered part, without animation
  under reduced motion.

### Search map

`components/search/search-map.tsx`: the map, then a preview of the tapped cafe
under it (a bordered box: name as an underlined link, place line, outline
Close button, targets at least 44px), then one muted line for cafes that are not
on the map. From `lg` the map always shows; below it, only when the page asks.
It fills the height its parent gives it (the map at least 320px). The map credit
is a small muted line under the map, never over it: on a narrow map it wraps and
would cover the lowest pins.

## Photography

No cafe has a photo yet. When one is added:

- **Crop.** A landscape 3:2 crop that fills its frame (`object-cover`), centred on
  the cafe itself; never stretched. The 3:2 ratio is a starting value, not taken
  from the board.
- **Credit.** A visible caption names the photographer and the licence, and links
  to the source.
- **Licence.** Only free-licensed images may be committed: public domain, CC0,
  CC BY, CC BY-SA, or the owner's own.
- **Shown by link.** A cafe's own website share image may be shown by linking to
  it, hotlinked from the cafe's site, only while the app runs locally. Such an
  image is never downloaded, stored or committed. Revisit this rule before the
  site goes public.
- **No photo.** A cafe with no photo gets a layout that looks finished without
  one: the name leads in large bold type under a rule. No broken image, no grey box
  and no "no photo" text.

## Floating sheet

`Sheet` (`components/ui/sheet.tsx`) holds the list and the cafe over the map.
It is a region with its own label, not a modal: no backdrop and no focus trap,
and the rest of the page stays usable. It has a `header` and content, a surface
(`background` for the list, `card` for a cafe) and, when given `onClose`, a
round Close button, 32px drawn with a 44px tap area.

Below 900px (the `wide` breakpoint) it floats 8px from the left, right and
bottom edges, or the phone's safe area where that is more, with 30px corners and
`shadow-float`. The page keeps its position (`position`, `onPositionChange`):

- **peek**: the grab bar and header only, about 96px; the content takes no focus.
- **half**: the top edge 478px above the bottom (`halfHeight` changes it), never
  above full.
- **full**: up to 10px below the top of the window.

Dragging the grab bar or header follows the finger and settles on the nearest
position; a quick flick goes one position on. Scrolling the content never moves
the sheet. The 36 by 5px grab bar is a button: Enter or Space goes to the next
position (full back to peek), and the Up and Down arrows move one.

From 900px it is a panel 408px wide, 20px from the left and bottom, with 28px
corners, no grab bar and no positions. `top` sets where it starts (84px under
the search bar, 20px for a cafe). It is as tall as its content, up to the space
there is, and then the content scrolls.

Height changes take 250ms (`--duration-sheet`); with reduced motion it does not
move but jumps.

## Shell and widths

Designed at 390px (phone) and 1440px (desktop), with neither treated as the
afterthought. No page scrolls in the horizontal direction at either width: rows
wrap, and a wide table scrolls inside its own box. Page content sits in one
centred column (see Spacing).

## Page layouts

- **Home (`/`).** One centred column (`max-w-3xl`) inside the shell below `lg`.
  From `lg`, when there are cafes, it takes the shell's full width and, under
  the search box, chips and notes, two equal columns: the results on the left
  and the search map on the right, sticky, as high as the window less 16px at
  each end. There is no "Map" or "List" link there. Below `lg`, an outline "Map"
  link (44px high) stands above the results and leads to `view=map`, where the
  map takes the list's place at 75% of the window's height (so the page can
  still be scrolled beside it) and a "List" link returns. With no cafe there is
  no map and no link. Top to bottom: the `h1`, the labelled
  search box with the page's one primary button beside it (both 44px high);
  with no search, three example searches as underlined links; the chips and
  the notes directly under them; an `h2` with the number of cafes (or "Good
  places to start"), and under it, when there are matches, one muted line for
  each wish no matching cafe is confirmed for; the results as one ordered list;
  "Show more" (outline, 44px high) with "Showing 20 of 43" beside it; at the
  limit of 200 a line says how to narrow the list instead. With no search the
  list is the good places to start: at most 12 cards of cafes with something
  good confirmed or marked work friendly, a chain once, spread over
  neighborhoods, with no paging or "Show more". Cards
  stand 8px apart; a thin rule opens the run of rows. A search with no
  cafe says so and links to `/`.
- **Public cafe page (`/cafes/<id>`).** One column (`max-w-3xl`); from `lg`,
  `max-w-5xl` with "Working here" on the left and "Find it" on the right.
  Top to bottom: "Back to the search" (44px high, arrow icon); under a thin
  rule the `h1` (`text-2xl`, `text-3xl` from `sm`) and a muted line with the
  borough and zip code (the address when there is no borough); "Working here"
  (`h2`) with the facts as badges in the search's tones (yes `success`, partly
  and "Reports vary on ..." `outline`, no `secondary`) and one muted line for
  the unknown subjects, or only one muted sentence when nothing is known; "Find
  it" (`h2`) with the address, the website as an external link showing its host
  (44px high) and the small map. With stored opening hours, "Hours" (`h2`) sits
  just above "Find it", in the same column: a plain list, one line per stored
  part, worded as stored. With a photo, a figure above the `h1`, at most
  `max-w-2xl`: a 3:2 crop (`object-cover`), and under it the caption
  "Photo: <credit>", a muted external link to the source (44px high). A photo
  that fails to load takes its frame and caption with it. No card or stand-in: a
  part with nothing to show is left out. Designed for the sparse cafe first.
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
