# Public cafe page screenshots

Taken on 2026-12-28 from a production build with `CAFE_DATA_SOURCE=fixture`, at
390px (phone) and 1440px (desktop), full page (task 311). Map tiles are from
OpenFreeMap.

| Page                                            | Phone (390 px)                                                                                      | Desktop (1440 px)                                                                                      |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `/cafes/417`: several facts and a website       | <img src="screenshots/cafe-417-390.png" width="240" alt="Several facts and a website, phone">       | <img src="screenshots/cafe-417-1440.png" width="560" alt="Several facts and a website, desktop">       |
| `/cafes/611`: two facts, no website             | <img src="screenshots/cafe-611-390.png" width="240" alt="Two facts, no website, phone">             | <img src="screenshots/cafe-611-1440.png" width="560" alt="Two facts, no website, desktop">             |
| `/cafes/2210`: no facts, with website and map   | <img src="screenshots/cafe-2210-390.png" width="240" alt="No facts, with website and map, phone">   | <img src="screenshots/cafe-2210-1440.png" width="560" alt="No facts, with website and map, desktop">   |
| `/cafes/163`: no facts, borough, website or map | <img src="screenshots/cafe-163-390.png" width="240" alt="No facts, borough, website or map, phone"> | <img src="screenshots/cafe-163-1440.png" width="560" alt="No facts, borough, website or map, desktop"> |

## Hours and photo (task 312)

No real cafe has opening hours or a photo yet, so these are made-up test rows:
hours and photo rows added to the working copy of `fixtures/dataset.json` for one
production build (2026-12-28) and not committed. The cafes are real; their
hours, photos, photo credits and photo addresses here are invented. The
pictures are generated drawings that the screenshot script served in place of
the image addresses: a tall one (800x1800) and a wide one (3000x800), each with
a circle that stays round in the 3:2 crop. The third image address answered 404.
For a cafe with neither, see `/cafes/163` above.

| Page                                               | Phone (390 px)                                                                                        | Desktop (1440 px)                                                                                        |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `/cafes/417`: hours and a photo, tall source       | <img src="screenshots/cafe-417-hours-photo-tall-390.png" width="240" alt="Tall photo source, phone">  | <img src="screenshots/cafe-417-hours-photo-tall-1440.png" width="560" alt="Tall photo source, desktop">  |
| `/cafes/2210`: hours and a photo, wide source      | <img src="screenshots/cafe-2210-hours-photo-wide-390.png" width="240" alt="Wide photo source, phone"> | <img src="screenshots/cafe-2210-hours-photo-wide-1440.png" width="560" alt="Wide photo source, desktop"> |
| `/cafes/611`: hours and a photo that fails to load | <img src="screenshots/cafe-611-failed-photo-390.png" width="240" alt="Failed photo, phone">           | <img src="screenshots/cafe-611-failed-photo-1440.png" width="560" alt="Failed photo, desktop">           |
