# The new home: the real-browser check

Task 459. What the built home (`/`) does in a browser, against the finish line of
opportunity 126 (D1 to D6) and option B's mockups
([b-home](../v2-mockups/b-home.html), [b-search](../v2-mockups/b-search.html)).

Date: 2026-12-31
Commit: 511e27e

## How it was checked

`next build`, then `next start` on the fixture (`CAFE_DATA_SOURCE=fixture`, 47
cafes), in this machine's Google Chrome, headless, with software WebGL, driven by
throwaway scripts (the preinstalled Playwright and the DevTools protocol). The
map tiles came live from OpenFreeMap. The scripts and the large set stay outside
the repo; no package was added. The walk was done at 390 x 844 by touch and at
1440 x 900 by mouse and then by keyboard only, in light and dark. The location
was a set position (allowed) or a refused permission: no real phone, GPS or
screen reader was used.

The walk ran on `80cb407`. One small fix was made after it (`511e27e`, the face
behind the search box's clear cross); the axe runs and the screenshots were done
again on that commit.

**Re-check of the map credit (task 508), 2027-01-02, commit 5a74be3.** On phones
the credit is now folded into an "i" button, whose square is not counted as in
view. Checked on the fixture, production build, headless Chromium by emulated
touch: the opening screen and a pin tap at 390 x 844 (light and dark), a search
("bright side") with its pin tap and the opened credit at 320 x 640 (light and
dark), the opening screen at 768 x 1024 (light), the opening pin dragged under
the button (390, light: "0 in view"), and axe at 390 x 844 and 320 x 640 with
the credit closed and open (no violation). The rest of this record, the
screenshots included, is from the walk above and was not done again.

## Results

D1: opening `/` shows the map with nearby pins and the list. D2: chips and typed
search filter both. D3: panning updates the list. D4: works by touch at 390px and
with mouse and keyboard at 1440px. D5: no "No info on" text. D6: axe finds no
serious issue.

| Check | Width | Theme | Result | Note                                                                                     |
| ----- | ----- | ----- | ------ | ---------------------------------------------------------------------------------------- |
| D1    | 390   | light | Pass   | The one cafe in view has its whole pin above the sheet, and a tap opens it (task 508)    |
| D1    | 390   | dark  | Pass   | The one cafe in view has its whole pin above the sheet, and a tap opens it (task 508)    |
| D1    | 1440  | light | Pass   | Five pins and the same five cafes in the panel                                           |
| D1    | 1440  | dark  | Pass   | Five pins and the same five cafes in the panel                                           |
| D2    | 390   | light | Pass   | Each chip, Wi-Fi with Outlets and the searches gave the same pins and rows               |
| D2    | 390   | dark  | Pass   | Each chip, Wi-Fi with Outlets and the searches gave the same pins and rows               |
| D2    | 1440  | light | Pass   | Each chip, Wi-Fi with Outlets and the searches gave the same pins and rows               |
| D2    | 1440  | dark  | Pass   | Each chip, Wi-Fi with Outlets and the searches gave the same pins and rows               |
| D3    | 390   | light | Pass   | After finger drags and pinches the list held exactly the pins in the uncovered map       |
| D3    | 390   | dark  | Pass   | After finger drags and pinches the list held exactly the pins in the uncovered map       |
| D3    | 1440  | light | Pass   | After mouse drags, wheel and arrow keys the list held exactly the uncovered pins         |
| D3    | 1440  | dark  | Pass   | After mouse drags, wheel and arrow keys the list held exactly the uncovered pins         |
| D4    | 390   | light | Pass   | Every step of the walk worked by touch, the grab bar by drag and by tap                  |
| D4    | 390   | dark  | Pass   | Every step of the walk worked by touch, the grab bar by drag and by tap                  |
| D4    | 1440  | light | Pass   | Mouse steps worked; by keyboard every step worked, focus stayed visible and off the body |
| D4    | 1440  | dark  | Pass   | Mouse steps worked; by keyboard every step worked, focus stayed visible and off the body |
| D5    | 390   | light | Pass   | No "No info on", no "closed" and no name in capitals in any state                        |
| D5    | 390   | dark  | Pass   | No "No info on", no "closed" and no name in capitals in any state                        |
| D5    | 1440  | light | Pass   | No "No info on", no "closed" and no name in capitals in any state                        |
| D5    | 1440  | dark  | Pass   | No "No info on", no "closed" and no name in capitals in any state                        |
| D6    | 390   | light | Pass   | axe found no violation of any level in the six states below                              |
| D6    | 390   | dark  | Pass   | axe found no violation of any level in the six states below                              |
| D6    | 1440  | light | Pass   | axe found no violation of any level in the four states below                             |
| D6    | 1440  | dark  | Pass   | axe found no violation of any level in the four states below                             |

### Fixed in this check

- The cross that clears the search box had no face; the mockup has a small round
  one. It has one now (`tests/search-bar-clear.test.tsx`).

## The walk

| Step                 | 390 by touch                                                    | 1440 by mouse and keyboard                                           |
| -------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------- |
| Open, pan, zoom      | Drag and pinch; list followed                                   | Drag, wheel, arrow keys and `-` on the focused map; list followed    |
| Scroll the list      | Swipe inside the sheet                                          | Wheel; Tab to "Show 30 more", Enter puts focus on the first new row  |
| Chips, two together  | Tap on and off                                                  | Space and Enter; focus stays on the chip                             |
| Place, cafe, wish    | "Williamsburg", "Devocion", "quiet with outlets"                | The same, typed; a removed chip passes focus to the next chip        |
| No matches and out   | "Quiet" in Staten Island; "Clear all"                           | The same by keyboard; focus goes to the list's heading               |
| Nothing in view      | "No cafes here."; "Back to New York cafes" by tap               | "Back to New York cafes" by Enter brings five cafes back             |
| Near me              | Allowed: dot and "centered" status. Refused: one line, chip off | The same by keyboard                                                 |
| Open a cafe, go back | Tap a row; Close and the browser's Back return to the list      | Pin by mouse, row by Enter; Escape and Close return focus to the row |
| Grab bar             | Drag between full, half and peek; a tap cycles the three        | None from 900px (a side panel)                                       |

Pins and list (criterion 2): the ids of the pins inside the part of the screen not
covered by the bar, chips, sheet or panel were compared with the ids of the rows
(all pages of them) after 8 or 9 pans and zooms, each of the four chips, Wi-Fi
with Outlets, and three or more searches, at both widths, in light and dark. No
step differed. At the time of this walk the map credit strip was counted as uncovered
map; since task 508 there is no strip on a phone, and the square under the credit
button is not counted. ("Open now" filters nothing, as there are no hours.)

## axe

axe-core 4.14.1, the whole document, every rule. "No matches" is "Quiet" on and
the search "in Staten Island".

| State           | Width | Theme | Serious | Critical |
| --------------- | ----- | ----- | ------- | -------- |
| Opening         | 390   | light | 0       | 0        |
| Opening         | 390   | dark  | 0       | 0        |
| Two chips on    | 390   | light | 0       | 0        |
| Two chips on    | 390   | dark  | 0       | 0        |
| No matches      | 390   | light | 0       | 0        |
| No matches      | 390   | dark  | 0       | 0        |
| Sheet at peek   | 390   | light | 0       | 0        |
| Sheet at peek   | 390   | dark  | 0       | 0        |
| Sheet at full   | 390   | light | 0       | 0        |
| Sheet at full   | 390   | dark  | 0       | 0        |
| Near me refused | 390   | light | 0       | 0        |
| Near me refused | 390   | dark  | 0       | 0        |
| Opening         | 1440  | light | 0       | 0        |
| Opening         | 1440  | dark  | 0       | 0        |
| Two chips on    | 1440  | light | 0       | 0        |
| Two chips on    | 1440  | dark  | 0       | 0        |
| No matches      | 1440  | light | 0       | 0        |
| No matches      | 1440  | dark  | 0       | 0        |
| Near me refused | 1440  | light | 0       | 0        |
| Near me refused | 1440  | dark  | 0       | 0        |

## Other widths

No sideways page scroll (`scrollWidth` equal to the window) at 320, 390, 768,
899, 900 and 1440px, or at 844 x 390.

| Window     | What was seen                                                                                                                            | Follow-up |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| 320 x 640  | Some map and the credit button show under the chips, and a searched pin can be tapped; the opening view still says "No cafes here."      | 500       |
| 320 x 568  | The half sheet cuts through the chips                                                                                                    | 500       |
| 768 x 1024 | Search, chips and rows fine; the lowest pin is clear of the credit button                                                                |           |
| 899 x 900  | Bottom sheet, fine                                                                                                                       |           |
| 900 x 900  | Side panel, fine                                                                                                                         |           |
| 844 x 390  | Opens with the half sheet over the whole window: no search bar, and "No cafes here." A shared search link says "0 matches" the same way. | 500       |

At 844 x 390 (and 667 x 375) both the search bar and a row can be reached, but
not at once and not in an obvious way: drag the sheet down to peek for the search
bar; from peek, a fast flick up to full keeps the rows. A tap on the grab bar or
a slow drag goes to half, where the list is empty again. The only button on the
opening screen, "Back to New York cafes", does nothing there: after a tap the
sheet still says "0 in view / No cafes here." This is the worst thing this check
found.

## About 4,500 cafes

A scratch copy of the app, with a generated set in place of the fixture: invented
names, places clustered by neighborhood (about as dense in Midtown and downtown as
the live data), and confirmed facts on 2.4% of the cafes (108).

Cafes in the large set: 4,500

Pins shown is from the start of the navigation to the first frame with a pin or
cluster, the worst of five fresh visits. List updated is from the end of a drag
to the frame after the list changed, the worst of six drags at each of zoom 15,
13 and 11, over two or three runs on a shared four-core machine.

| Measure                | Measured | Note                                                                                                                                                                                 |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Compressed HTML of `/` | 116 KB   | gzip, 115,736 bytes (931 KB before compression)                                                                                                                                      |
| Pins shown, 390        | 1.75 s   | Five visits took 1.49 to 1.75 s                                                                                                                                                      |
| Pins shown, 1440       | 1.63 s   | Five visits took 1.42 to 1.63 s                                                                                                                                                      |
| List updated, 390      | 182 ms   | Quieter runs stayed under 125 ms                                                                                                                                                     |
| List updated, 1440     | 400 ms   | Usually 300 to 340 ms at zoom 15 and 13, also on a quiet machine (up to 400); under 240 ms at zoom 11. Follow-up: Home list on desktop: update within 300 ms with thousands of cafes |

A chip press usually changed the list in under 150 ms (60 to 130 ms; one press
at 1440 took 491 ms in the review). axe on the large set: 0 serious,
0 critical.

### Crowding

For opportunity 141, with the large set:

- Zoom 15 (the opening zoom; no clusters): pins pile on each other. At 1440,
  414 cafes are in view and many pins overlap two or three deep, hiding street
  and place names; at 390 there are 56, with several stacks.
- Zoom 13 and 11: clusters with counts, readable and evenly spread (465 and 1,224
  cafes at 390; 2,053 and 4,219 at 1440).
- No cafe has its name on the map at any zoom.

## Differences from b-home and b-search

| Difference                                                             | Outcome | Reason                                                      |
| ---------------------------------------------------------------------- | ------- | ----------------------------------------------------------- |
| The clear cross of the search box had no round face                    | Fixed   |                                                             |
| A wide, repeated map credit lies over the map                          | Open    | Fixed below 900px (task 508); on desktop: tasks 495 and 496 |
| No cafe names beside the pins                                          | Left    | Opportunity 141 decides how names and crowding work         |
| Rows have no thumbnail pictures                                        | Left    | No cafe has a photo in the data yet                         |
| Most rows have only a name and area, few fact icons                    | Left    | Data is thin; task 136 is about it                          |
| Rows are 84px high on desktop, not 82px                                | Open    | Task 447 is about it                                        |
| Real street map with transit and place labels, not the drawn sample    | Left    | These are the free OpenFreeMap styles                       |
| The grab bar is darker than in the mockup                              | Left    | Made easier to see on purpose by task 437                   |
| A filtered list adds "Showing only cafes where this is confirmed."     | Left    | Unknown must not read as "no" with thin data                |
| The words "laptop work" make a "Laptop friendly" chip, not Wi-Fi chips | Left    | The search only claims what the typed words say             |

## Open

Known before this check, and not waited for:

- No score on any row: tasks and opportunities 119 and 122 (score).
- Rows without facts: 136.
- Keyboard focus and "selected" look the same on a row: 433.
- Row height on desktop: 447.

(438, the sheet's peek height, is done.)

Seen in this check:

- 500: the half sheet does not follow a short or sideways window (above).
- 495, 496: on desktop the map credit hides pins and takes a lot of room.
- 509: a "Name: ..." chip looks on when its words were left out.
- 516 and 517: an empty filtered list says much the same in three lines, and at
  peek shows no way on.
- The desktop list update can pass 300 ms with thousands of cafes (above).
- The browser gets a 404 for `/favicon.ico`: the app has no icon.

## Screenshots

| State        | 390 light                                     | 390 dark                                | 1440 light                                | 1440 dark                                |
| ------------ | --------------------------------------------- | --------------------------------------- | ----------------------------------------- | ---------------------------------------- |
| Opening      | [view](screenshots/home-390-light.webp)       | [view](screenshots/home-390-dark.webp)  | [view](screenshots/home-1440-light.webp)  | [view](screenshots/home-1440-dark.webp)  |
| Two chips on | [view](screenshots/chips-390-light.webp)      | [view](screenshots/chips-390-dark.webp) | [view](screenshots/chips-1440-light.webp) | [view](screenshots/chips-1440-dark.webp) |
| No matches   | [view](screenshots/no-matches-390-light.webp) |                                         |                                           |                                          |
