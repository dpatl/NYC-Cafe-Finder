# Design system v2: the real-browser check

Task 415. What the built app looks like in a browser, against option B's mockups (`../v2-mockups/`).

Date: 2026-12-30
Commit: 0ca49c4

## How it was checked

`next build`, then `next start` on the fixture (`CAFE_DATA_SOURCE=fixture`), driven over the DevTools protocol in this machine's Google Chrome, headless (Playwright's Chromium was not installed). The scripts are throwaway and stay outside the repo; nothing was added to `package.json`. Each page was opened at 390 x 844 (touch) and 1440 x 900, with `prefers-color-scheme` light and dark. Heights, radii and colours are computed styles; contrast is computed from each text's colour and the background behind it (disabled controls left out, as WCAG does). Every number below was measured on the commit above, except those said to be from before a fix.

## Screenshots

| Page                         | 390 light                                       | 390 dark                                       | 1440 light                                       | 1440 dark                                       |
| ---------------------------- | ----------------------------------------------- | ---------------------------------------------- | ------------------------------------------------ | ----------------------------------------------- |
| `/admin/design` (whole page) | [view](screenshots/admin-design-390-light.webp) | [view](screenshots/admin-design-390-dark.webp) | [view](screenshots/admin-design-1440-light.webp) | [view](screenshots/admin-design-1440-dark.webp) |
| `/` (first screen)           | [view](screenshots/home-390-light.webp)         | [view](screenshots/home-390-dark.webp)         | [view](screenshots/home-1440-light.webp)         | [view](screenshots/home-1440-dark.webp)         |

The pictures are 1x, except the two phone pictures of `/`, which are 2x. The two 1440 pictures of `/admin/design` were taken on the commit above; the other six on 589e5a0, and the change since then (the cafe row from 900px) is not in them.

## Results

| Page               | Width | Theme | Result | Sideways scroll | Note                                                                    |
| ------------------ | ----- | ----- | ------ | --------------- | ----------------------------------------------------------------------- |
| `/admin/design`    | 390   | light | Fixed  | No              | Swatch label fixed here; two lines cut with an ellipsis on purpose      |
| `/admin/design`    | 390   | dark  | Fixed  | No              | Swatch label fixed here; two lines cut with an ellipsis on purpose      |
| `/admin/design`    | 1440  | light | Fixed  | No              | Three differences fixed here; two lines cut with an ellipsis on purpose |
| `/admin/design`    | 1440  | dark  | Fixed  | No              | Three differences fixed here; two lines cut with an ellipsis on purpose |
| `/`                | 390   | light | Pass   | No              | Layout differences left, see below                                      |
| `/`                | 390   | dark  | Pass   | No              | Layout differences left, see below                                      |
| `/`                | 1440  | light | Pass   | No              | Layout differences left, see below                                      |
| `/`                | 1440  | dark  | Pass   | No              | Layout differences left, see below                                      |
| `/cafes/739`       | 390   | light | Pass   | No              | Layout differences left, see below                                      |
| `/cafes/739`       | 390   | dark  | Pass   | No              | Layout differences left, see below                                      |
| `/cafes/739`       | 1440  | light | Pass   | No              | Layout differences left, see below                                      |
| `/cafes/739`       | 1440  | dark  | Pass   | No              | Layout differences left, see below                                      |
| `/cafes`           | 390   | light | Pass   | No              | One axe finding that is not contrast, see axe                           |
| `/cafes`           | 390   | dark  | Pass   | No              | One axe finding that is not contrast, see axe                           |
| `/cafes`           | 1440  | light | Pass   | No              | One axe finding that is not contrast, see axe                           |
| `/cafes`           | 1440  | dark  | Pass   | No              | One axe finding that is not contrast, see axe                           |
| `/admin/cafes/739` | 390   | light | Pass   | No              | One axe finding that is not contrast, see axe                           |
| `/admin/cafes/739` | 390   | dark  | Pass   | No              | One axe finding that is not contrast, see axe                           |
| `/admin/cafes/739` | 1440  | light | Pass   | No              | One axe finding that is not contrast, see axe                           |
| `/admin/cafes/739` | 1440  | dark  | Pass   | No              | One axe finding that is not contrast, see axe                           |
| `/conflicts`       | 390   | light | Pass   | No              |                                                                         |
| `/conflicts`       | 390   | dark  | Pass   | No              |                                                                         |
| `/conflicts`       | 1440  | light | Pass   | No              |                                                                         |
| `/conflicts`       | 1440  | dark  | Pass   | No              |                                                                         |
| `/explore`         | 390   | light | Pass   | No              |                                                                         |
| `/explore`         | 390   | dark  | Pass   | No              |                                                                         |
| `/explore`         | 1440  | light | Pass   | No              |                                                                         |
| `/explore`         | 1440  | dark  | Pass   | No              |                                                                         |
| `/map`             | 390   | light | Pass   | No              |                                                                         |
| `/map`             | 390   | dark  | Pass   | No              |                                                                         |
| `/map`             | 1440  | light | Pass   | No              |                                                                         |
| `/map`             | 1440  | dark  | Pass   | No              |                                                                         |

No page was wider than the window or could be scrolled sideways, and no text was cut off except by the cafe row's one-line summary.

## Parts

Measured on `/admin/design`; expected values are those of `b.css`. The radius is the one drawn (half the height for a pill). The chip is the one that is off; the row at 390 is "Name Only", whose text is no taller than a row's picture, and at 1440 "Teacup Harbour", an ordinary row (name, area, icons); the button is size `touch`; the sheet is the sample sheet (on a phone at its lowest height, so its height is not compared with the mockup: the two columns repeat the measure). `b.css` draws only a search box (52px high), so the input's expected height is the app's own control height. The input's background, outline and radius are likewise the app's own: the only field `b.css` draws is the floating search box (white in light, #1e2621 in dark, a shadow, no outline, 26px radius), which idea 126 builds.

"Name Only" is not a typical row. Ordinary rows ("Teacup Harbour", "Saucer and Spoon") are 86.8px high at 390 against the mockup's 86.0px, in both themes. At 1440 they are 84px, like "Name Only", against the mockup's 82px: the expected height there is the app's own minimum (see Differences).

| Part      | Theme | Width | Expected height | Measured height | Expected radius | Measured radius | Expected text | Measured text | Expected background | Measured background |
| --------- | ----- | ----- | --------------- | --------------- | --------------- | --------------- | ------------- | ------------- | ------------------- | ------------------- |
| chip      | light | 390   | 36              | 36              | 18              | 18              | #16201a       | #16201a       | #ffffff             | #ffffff             |
| chip      | light | 1440  | 36              | 36              | 18              | 18              | #16201a       | #16201a       | #ffffff             | #ffffff             |
| chip      | dark  | 390   | 36              | 36              | 18              | 18              | #eff5f1       | #eff5f1       | #1e2621             | #1e2621             |
| chip      | dark  | 1440  | 36              | 36              | 18              | 18              | #eff5f1       | #eff5f1       | #1e2621             | #1e2621             |
| fact icon | light | 390   | 22              | 22              | 11              | 11              | #ffffff       | #ffffff       | #16703f             | #16703f             |
| fact icon | light | 1440  | 22              | 22              | 11              | 11              | #ffffff       | #ffffff       | #16703f             | #16703f             |
| fact icon | dark  | 390   | 22              | 22              | 11              | 11              | #052312       | #052312       | #55c886             | #55c886             |
| fact icon | dark  | 1440  | 22              | 22              | 11              | 11              | #052312       | #052312       | #55c886             | #55c886             |
| row       | light | 390   | 84              | 84              | 20              | 20              | #16201a       | #16201a       | #ffffff             | #ffffff             |
| row       | light | 1440  | 84              | 84              | 20              | 20              | #16201a       | #16201a       | #ffffff             | #ffffff             |
| row       | dark  | 390   | 84              | 84              | 20              | 20              | #eff5f1       | #eff5f1       | #1e2621             | #1e2621             |
| row       | dark  | 1440  | 84              | 84              | 20              | 20              | #eff5f1       | #eff5f1       | #1e2621             | #1e2621             |
| sheet     | light | 390   | 96              | 96              | 30              | 30              | #16201a       | #16201a       | #eef3ef             | #eef3ef             |
| sheet     | light | 1440  | 192             | 192             | 28              | 28              | #16201a       | #16201a       | #eef3ef             | #eef3ef             |
| sheet     | dark  | 390   | 96              | 96              | 30              | 30              | #eff5f1       | #eff5f1       | #121714             | #121714             |
| sheet     | dark  | 1440  | 192             | 192             | 28              | 28              | #eff5f1       | #eff5f1       | #121714             | #121714             |
| button    | light | 390   | 46              | 46              | 23              | 23              | #ffffff       | #ffffff       | #16703f             | #16703f             |
| button    | light | 1440  | 46              | 46              | 23              | 23              | #ffffff       | #ffffff       | #16703f             | #16703f             |
| button    | dark  | 390   | 46              | 46              | 23              | 23              | #052312       | #052312       | #55c886             | #55c886             |
| button    | dark  | 1440  | 46              | 46              | 23              | 23              | #052312       | #052312       | #55c886             | #55c886             |
| input     | light | 390   | 36              | 36              | 18              | 18              | #16201a       | #16201a       | #eef3ef             | #eef3ef             |
| input     | light | 1440  | 36              | 36              | 18              | 18              | #16201a       | #16201a       | #eef3ef             | #eef3ef             |
| input     | dark  | 390   | 36              | 36              | 18              | 18              | #eff5f1       | #eff5f1       | #121714             | #121714             |
| input     | dark  | 1440  | 36              | 36              | 18              | 18              | #eff5f1       | #eff5f1       | #121714             | #121714             |

## Contrast

The lowest contrast of any text on the 8 pages at both widths.

| Theme | Lowest normal text | Lowest large text |
| ----- | ------------------ | ----------------- |
| light | 5.46               | 14.89             |
| dark  | 6.14               | 14.03             |

Before the fix the lowest was 3.29 (light) and 4.49 by axe (dark): the word "input" on its colour swatch.

## axe

Serious or critical contrast issues open: 0

axe-core 4.14.1, injected from `web/node_modules` (it is already there through `eslint-config-next`), run on all 32 combinations. On `/explore` it could not judge 12 chart labels; the computed-style pass above covers them. One serious finding that is not about contrast is open: `label-content-name-mismatch` on the "Show on map" links of `/cafes` (42) and `/admin/cafes/739` (1), whose accessible name ("Show NAME on map") does not contain the visible words unbroken. It is not a matter of the look, so it was left.

## Differences

| Difference                                                                                                                                                                                                             | Outcome | Reason                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------- |
| `/admin/design`: the label on the `input` swatch had a contrast of 3.29 (light) and 4.49 (dark)                                                                                                                        | Fixed   | The swatch is now a card outlined in that colour                  |
| Body text was 16px on a 24px line; the mockup and the type scale have 15px on 21px                                                                                                                                     | Fixed   |                                                                   |
| `/admin/design`, from 900px: the sample sheet, a side panel there, covered the samples at the left                                                                                                                     | Fixed   |                                                                   |
| Cafe row from 900px: 10px above and below the text, against 8px in `b.css`, which made ordinary rows 86.8px high                                                                                                       | Fixed   | 8px from 900px                                                    |
| Cafe row from 900px: 84px high, against 82px in the mockup                                                                                                                                                             | Left    | Task 413 sets at least 84px at every width                        |
| Button, size `touch`: 16px text against 15px in the mockup                                                                                                                                                             | Left    | Task 410's spec ("46px high, text-md") and its test set 16px text |
| `/`: the search is a 44px outlined field in the page, not the mockup's 52px floating box                                                                                                                               | Left    | Page layout, which idea 126 rebuilds                              |
| `/`: results show word badges instead of the row's fact icons: solid green for a yes ("Wi-Fi"), outlined for a limit or mixed reports ("Limited Wi-Fi", "Reports vary on outlets"), pale green for a no ("No outlets") | Left    | Result rows are part of idea 126's layout                         |
| `/`: the search chips are outlined buttons, not the new `Chip`                                                                                                                                                         | Left    | The search controls are rebuilt by idea 126                       |
| Header with a rule under it on one flat ground, very dark in the dark theme; the mockup floats everything over a map                                                                                                   | Left    | Page layout, which ideas 126 to 128 rebuild                       |
| `/cafes/739`: verdicts are badges on the page, not a list in a floating sheet                                                                                                                                          | Left    | The cafe sheet is idea 127                                        |
| The dark map is near black with faint streets, and reads as a dark box until its tiles arrive                                                                                                                          | Left    | Tile colours and streets are accepted differences                 |
| The map credit wraps to two lines at 390: over the small map on `/cafes/739` and over `/map` (40px), and below the map on `/` in Map view (32px)                                                                       | Left    | Maps are laid out by ideas 126 and 127                            |
