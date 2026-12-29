# V2 mockups: map first

Static pictures of the new map-first NYC Cafe Finder, following
[the redesign brief](../../../docs/frontend_redesign_v2_brief.md). This folder
has option A so far. Options B and C are still to come, and nothing needs an
answer yet.

Every cafe, street, account and quote shown here is made up.

The maps are drawn by hand, not real streets. Option A has no pictures of the
cafes and is meant to look complete without them.

The images show the Inter typeface. An iPhone or a Mac would show Apple's own
SF Pro instead.

## A. Quiet list

A blue accent, compact rows divided by hairlines, and lots of white space. On a
phone the list sits in a half-height sheet; on desktop it is a side panel, and
the cafe sheet takes the place of the list.

### Map and list

| Theme | Phone (390 px)                                                                                           | Desktop (1440 px)                                                                                           |
| ----- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Light | <img src="screenshots/a-home-390-light.png" width="240" alt="Option A, map with the list, phone, light"> | <img src="screenshots/a-home-1440-light.png" width="560" alt="Option A, map with the list, desktop, light"> |
| Dark  | <img src="screenshots/a-home-390-dark.png" width="240" alt="Option A, map with the list, phone, dark">   | <img src="screenshots/a-home-1440-dark.png" width="560" alt="Option A, map with the list, desktop, dark">   |

### Search with filters on

| Theme | Phone (390 px)                                                                                                            | Desktop (1440 px)                                                                                                            |
| ----- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Light | <img src="screenshots/a-search-390-light.png" width="240" alt="Option A, search with Wi-Fi and Outlets on, phone, light"> | <img src="screenshots/a-search-1440-light.png" width="560" alt="Option A, search with Wi-Fi and Outlets on, desktop, light"> |
| Dark  | <img src="screenshots/a-search-390-dark.png" width="240" alt="Option A, search with Wi-Fi and Outlets on, phone, dark">   | <img src="screenshots/a-search-1440-dark.png" width="560" alt="Option A, search with Wi-Fi and Outlets on, desktop, dark">   |

### Cafe sheet

| Theme | Phone (390 px)                                                                                    | Desktop (1440 px)                                                                                    |
| ----- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Light | <img src="screenshots/a-cafe-390-light.png" width="240" alt="Option A, cafe sheet, phone, light"> | <img src="screenshots/a-cafe-1440-light.png" width="560" alt="Option A, cafe sheet, desktop, light"> |
| Dark  | <img src="screenshots/a-cafe-390-dark.png" width="240" alt="Option A, cafe sheet, phone, dark">   | <img src="screenshots/a-cafe-1440-dark.png" width="560" alt="Option A, cafe sheet, desktop, dark">   |

## Extras: what your later requests would add

These two screens show a score out of 10, a one-line summary, mention counts,
likes and complaints, opening hours and a timeline of mentions. None of it is on
the screens above. They are drawn in light only.

### List with scores

| Theme | Phone (390 px)                                                                                                 | Desktop (1440 px)                                                                                                 |
| ----- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Light | <img src="screenshots/a-extras-home-390-light.png" width="240" alt="Option A, list with scores, phone, light"> | <img src="screenshots/a-extras-home-1440-light.png" width="560" alt="Option A, list with scores, desktop, light"> |

### Cafe sheet with the timeline

On a phone the sheet is pulled up to full height.

| Theme | Phone (390 px)                                                                                                       | Desktop (1440 px)                                                                                                       |
| ----- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Light | <img src="screenshots/a-extras-cafe-390-light.png" width="240" alt="Option A, cafe sheet with extras, phone, light"> | <img src="screenshots/a-extras-cafe-1440-light.png" width="560" alt="Option A, cafe sheet with extras, desktop, light"> |

## For developers

Each page is plain HTML with `shared.css` and the option's own stylesheet; open
a file in a browser to see it. The images are viewport screenshots of those
files in Playwright's Chromium: 390 x 844 at device scale 2 and 1440 x 900 at
scale 1, with the colour scheme set to light or dark. The script is a throwaway
kept outside the repo, and Playwright is not a dependency of `web/`. The fonts
are Inter from `@fontsource/inter`, with their licence in
[fonts/inter-OFL.txt](fonts/inter-OFL.txt).
