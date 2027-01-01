# Cafe sheet: the real-browser check

Task 466. The finished cafe sheet (tasks 460 to 465) against its finish line (E1 to E5) and option B's `b-cafe` (`../v2-mockups/`).

Date: 2026-12-31
Commit: 30d13bd

## How it was checked

`next build`, then `next start` with `CAFE_DATA_SOURCE=fixture`, driven by the machine's globally installed Playwright (1.63, headless Chromium) with throwaway scripts kept outside the repo. 390 x 844 with touch (taps, and drags and pinches sent as touch events) and 1440 x 900 with the mouse, then with the keyboard only, each in light and dark. Cafes 608, 287, 739, 2210 and 163 are from the committed fixture. The cafes with a photo, with hours, with both and with no address, and the set of 4,500 cafes, were generated into scratch copies of the app outside the repo; `fixtures/` did not change.

Map tiles loaded from OpenFreeMap: the script fetched them for the browser, as this sandbox reaches the network through a proxy. The made-up photo address was answered by the script too, and links that leave the app were answered with a stand-in page, so only their addresses were checked. The map's centre and zoom were read from the running MapLibre map. Not checked: a real phone, Safari, Firefox and a screen reader.

## Results

| Check | Width | Theme | Result | Note                                                                                                        |
| ----- | ----- | ----- | ------ | ----------------------------------------------------------------------------------------------------------- |
| E1    | 390   | light | Pass   | 6 rows and 8 pins, tapped, each opened the matching cafe without a page load                                |
| E1    | 390   | dark  | Pass   | 6 rows and 8 pins, tapped, each opened the matching cafe without a page load                                |
| E1    | 1440  | light | Pass   | 6 rows and 8 pins, clicked, each opened the matching cafe; by keyboard only rows open (see Open)            |
| E1    | 1440  | dark  | Pass   | 6 rows and 8 pins, clicked, each opened the matching cafe; by keyboard only rows open (see Open)            |
| E2    | 390   | light | Pass   | 9 cafes opened by address with status 200 and Close led to the list; 3 unknown ids answered 404             |
| E2    | 390   | dark  | Pass   | 9 cafes opened by address with status 200 and Close led to the list; 3 unknown ids answered 404             |
| E2    | 1440  | light | Pass   | 9 cafes opened by address with status 200 and Close led to the list; 3 unknown ids answered 404             |
| E2    | 1440  | dark  | Pass   | 9 cafes opened by address with status 200 and Close led to the list; 3 unknown ids answered 404             |
| E3    | 390   | light | Pass   | Back and Close after a pan, a pinch and a list swipe: centre 0 px off, same zoom, scroll and search         |
| E3    | 390   | dark  | Pass   | Back and Close after a pan, a pinch and a list swipe: centre 0 px off, same zoom, scroll and search         |
| E3    | 1440  | light | Pass   | Back, Close and Escape after a pan, a zoom and a list scroll: centre 0 px off, same zoom, scroll and search |
| E3    | 1440  | dark  | Pass   | Back, Close and Escape after a pan, a zoom and a list scroll: centre 0 px off, same zoom, scroll and search |
| E4    | 390   | light | Pass   | With photo, hours, both, neither and no address: no empty heading, gap or placeholder                       |
| E4    | 390   | dark  | Pass   | With photo, hours, both, neither and no address: no empty heading, gap or placeholder                       |
| E4    | 1440  | light | Pass   | With photo, hours, both, neither and no address: no empty heading, gap or placeholder                       |
| E4    | 1440  | dark  | Pass   | With photo, hours, both, neither and no address: no empty heading, gap or placeholder                       |
| E5    | 390   | light | Pass   | No sideways scroll, axe clean at half and full, sheet drags between all three heights                       |
| E5    | 390   | dark  | Pass   | No sideways scroll, axe clean at half and full, sheet drags between all three heights                       |
| E5    | 1440  | light | Fixed  | The focused map showed only a hairline at the window edge; it now has a 2px ring inside                     |
| E5    | 1440  | dark  | Fixed  | The focused map showed only a hairline at the window edge; it now has a 2px ring inside                     |

E1 to E5 are the finish line of opportunity 127: every pin and row opens the sheet; a cafe's address works when opened directly; Back restores the list and map; it looks complete with and without photo and hours; it was checked at both widths in light and dark.

## The walk

- Opened from a row and from a pin; followed Directions, Website and Open in Apple Maps (each opened a new tab and left the sheet) and a nearby cafe (no page load).
- On 2210 at 390, dragged the sheet to full, half, peek (96px, with name and Close in view) and back.
- Back, Forward and reload on an open cafe, with a search and the "Open now" chip on. A reload keeps the cafe; a cafe's address holds no search, so Close then leads to `/`, as designed.
- Unknown ids 999999, 0 and abc answered 404 with the not-found page and no sheet.
- The text of each sheet held no "No info on", "closed", quote mark, source, creator or mention count.

## Keyboard only, 1440

A pin cannot be opened by keyboard (see Open); the rows open the same cafes. Search box, chips, rows, then in the sheet Directions, Website, nearby cafes, Apple Maps and Close, then the map and its credit. Enter opened a row and a nearby cafe; Enter on Close, and Escape, closed. Focus went to the cafe's name on opening and to the cafe's row, else the list's heading, on closing. Every stop showed a focus ring and none was the page body between stops; only a fresh page load (reload, or a direct address) starts there, as on any page. Pan and zoom with the arrow and minus keys, list scroll by Tab, then Close and Escape brought back the same map and scroll (0 px).

## Back and Close

On `/?q=manhattan&with=open`, after a pan, a zoom and a list scroll. The same numbers in light and dark. "Center moved" and "List moved" are between just before opening and after return.

| Width | Action | Center moved | Zoom before | Zoom after | List moved | Search and chips |
| ----- | ------ | ------------ | ----------- | ---------- | ---------- | ---------------- |
| 390   | Back   | 0px          | 9.92        | 9.92       | 0px        | Kept             |
| 390   | Close  | 0px          | 9.92        | 9.92       | 0px        | Kept             |
| 1440  | Back   | 0px          | 12.41       | 12.41      | 0px        | Kept             |
| 1440  | Close  | 0px          | 12.41       | 12.41      | 0px        | Kept             |

## axe

axe-core 4.14.1, run on the whole page. 287, 739, 163 and the other made-up cafes also had 0 serious and 0 critical.

| Cafe            | Width | Theme | Sheet | Serious | Critical |
| --------------- | ----- | ----- | ----- | ------- | -------- |
| 608             | 390   | light | half  | 0       | 0        |
| 608             | 390   | light | full  | 0       | 0        |
| 608             | 1440  | light | panel | 0       | 0        |
| 608             | 390   | dark  | half  | 0       | 0        |
| 608             | 390   | dark  | full  | 0       | 0        |
| 608             | 1440  | dark  | panel | 0       | 0        |
| 2210            | 390   | light | half  | 0       | 0        |
| 2210            | 390   | light | full  | 0       | 0        |
| 2210            | 1440  | light | panel | 0       | 0        |
| 2210            | 390   | dark  | half  | 0       | 0        |
| 2210            | 390   | dark  | full  | 0       | 0        |
| 2210            | 1440  | dark  | panel | 0       | 0        |
| photo and hours | 390   | light | half  | 0       | 0        |
| photo and hours | 390   | light | full  | 0       | 0        |
| photo and hours | 1440  | light | panel | 0       | 0        |
| photo and hours | 390   | dark  | half  | 0       | 0        |
| photo and hours | 390   | dark  | full  | 0       | 0        |
| photo and hours | 1440  | dark  | panel | 0       | 0        |

## Sizes

No sideways scroll at 320, 390, 768, 899, 900 and 1440px, on the home and on 608, 739, 2210, 163 and the cafe with photo and hours, at half and at full. At 844 x 390 the name, Directions and Close could be reached on all five; with a photo, Directions starts at the bottom edge and a short scroll shows it whole.

## About 4,500 cafes

Cafes in the large set: 4,500

With 1,994 mentions, `/cafes/608`, on this machine, no throttling; the slowest of three runs at each width.

| Measure                               | Measured | Note                                                |
| ------------------------------------- | -------- | --------------------------------------------------- |
| Compressed HTML of `/cafes/608`       | 128 KB   | gzip; 971 KB before compression. Limit 500 KB       |
| Direct link until sheet and pin, 390  | 1.6 s    | Three runs: 1.0 to 1.6 s. Limit 3 s                 |
| Direct link until sheet and pin, 1440 | 1.8 s    | Three runs: 1.0 to 1.8 s. Limit 3 s                 |
| Tap to sheet, 390                     | 246 ms   | From a row and from a pin: 116 to 246 ms. Limit 1 s |
| Tap to sheet, 1440                    | 370 ms   | From a row and from a pin: 204 to 370 ms. Limit 1 s |

## Screenshots

| Cafe                    | 390 light                                           | 390 dark                                           | 1440 light                                           | 1440 dark                                           |
| ----------------------- | --------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------- |
| 608, with a summary     | [view](screenshots/cafe-608-390-light.webp)         | [view](screenshots/cafe-608-390-dark.webp)         | [view](screenshots/cafe-608-1440-light.webp)         | [view](screenshots/cafe-608-1440-dark.webp)         |
| 739, sources disagree   | [view](screenshots/cafe-739-390-light.webp)         | [view](screenshots/cafe-739-390-dark.webp)         | [view](screenshots/cafe-739-1440-light.webp)         | [view](screenshots/cafe-739-1440-dark.webp)         |
| 2210, nothing known     | [view](screenshots/cafe-2210-390-light.webp)        | [view](screenshots/cafe-2210-390-dark.webp)        | [view](screenshots/cafe-2210-1440-light.webp)        | [view](screenshots/cafe-2210-1440-dark.webp)        |
| Made-up photo and hours | [view](screenshots/cafe-photo-hours-390-light.webp) | [view](screenshots/cafe-photo-hours-390-dark.webp) | [view](screenshots/cafe-photo-hours-1440-light.webp) | [view](screenshots/cafe-photo-hours-1440-dark.webp) |
| 163, no coordinates     | [view](screenshots/cafe-163-390-light.webp)         |                                                    |                                                      |                                                     |

## Differences from b-cafe

| Difference                                                                                      | Outcome | Reason                                                      |
| ----------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------- |
| A credit line with a link sits between the photo and the name                                   | Left    | Photography rules want the credit beside every linked photo |
| A summary, then "What people like" and "What people complain about", come before "Good to know" | Left    | Task 463 asked for this order; the mockup predates it       |
| A row has one line, with no second line of detail under it                                      | Left    | The data has no such line, and quotes are never public      |
| The open cafe has a round pin in a ring, not the drop shape                                     | Left    | Design system v2 pins are round (DESIGN.md, "Maps")         |
| "Open in Apple Maps" is under the address                                                       | Left    | Directions offers both map apps to the visitor              |
| A sheet with much to say is taller and scrolls inside                                           | Left    | Its height follows the content, up to the space there is    |
| The map credit is a strip of one to three lines above the sheet, not a short corner label       | Left    | The map licences require the credit to be shown             |
| The real map has denser streets and, in dark, much fainter ones than the drawn sample           | Left    | These are the free OpenFreeMap styles, not a drawing        |

## Open

Known, and not waited for:

- The 1-10 score is not shown (tasks 358, 385).
- Search and chips are not beside an open cafe (opportunity 140).
- Other pins have no names (opportunity 141).
- Keyboard focus and "selected" look the same on a cafe row (task 433).
- A cafe row on desktop is 84px, the mockup 82px (task 447).
- After opening a cafe by its address, Escape does nothing until focus is in the page (one Tab or a click); Close works (task 535).
- The dark sheet's edge on a dark map was faint when this was checked. Task 439 gave the home sheet a ring in dark and landed after the check, so the dark pictures here predate it; the cafe sheet itself still has no ring.

Found here, too large for this task:

- On a 320 x 700 phone only about 100px of map are left above the half sheet, and the map credit covers part of the open cafe's pin. Follow-up: Keep the open cafe's pin clear of the map credit on a short phone.
- On a sideways phone (844 x 390) the half sheet is as tall as full and hides the map and the pin; at peek the map is back, with the pin cut off at its top edge. Follow-up: Leave map and pin in view beside a cafe on a sideways phone.
- A pin cannot be reached by keyboard; the rows of the list open the same cafes. Follow-up: Open a cafe from its pin with the keyboard.
