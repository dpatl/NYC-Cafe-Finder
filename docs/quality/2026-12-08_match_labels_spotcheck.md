# Owner spot-check of the match labels (task 117, 2026-12-08)

Criterion 1 of opportunity 15 ends with "the owner spot-checks 20 and disagrees on
at most 2". These are the 20 pairs. For each row, read the mention and decide
whether it means the cafe in the row, then write `y` or `n` in the last column
(`y` = you agree with the agent's label).

**Pass rule: at most 2 disagreements in the 20 rows.** With 3 or more, the labels
are not trusted and the numbers in `docs/quality/2026-12-08_match_thresholds.md`
have to be re-measured after a second labelling pass.

What the labels mean: `same` = the mention means this cafe row; `different` =
another business or another branch; `unsure` = the text cannot decide (it does not
count for or against the matcher).

How the 20 were picked (seed 15, no hand-picking): all 223 pairs of
`tests/fixtures/match_labels/mention_pairs.json` were ordered by
`sha256("15" + 0x1f + "spotcheck" + 0x1f + pair_id)`; the first 8 `auto` pairs were
taken, then the first 4 pairs labelled `different`, then the next 8 pairs in that
order whatever their stratum or label. Result: 10 auto, 3 review_suggested,
7 review_candidate; 12 same, 4 different, 4 unsure.

| pair_id | stratum | raw_name | location_hint | mention text | document_url | cafe name | cafe address | label | label_evidence | owner agrees (y/n) |
|---|---|---|---|---|---|---|---|---|---|---|
| m395-c1469 | review_candidate | Picky Barista | Upper West Side | Many coffee shops Joe and the Juice, Picky Barista | https://www.reddit.com/r/Upperwestside/comments/1m0tdj9/ | PICKY BARISTA | 667 COLUMBUS AVENUE | unsure | Upper West Side thread names "Picky Barista" with no street; three Picky Barista rows are on the Upper West Side. |  |
| m607-c3194 | auto | Black Cat LES | Lower East Side | is a cozy tea and coffee house on the Lower East Side | https://www.theglobalcircle.com/8-of-the-best-laptop-friendly-work-cafes-in-new-york-city-usa | Black Cat LES | 172 Rivington St | same | Post places "Black Cat LES" in Lower East Side; the cafe row Black Cat LES is at 172 Rivington St, Manhattan, in that neighbourhood. |  |
| m533-c611 | auto | Devoción | Williamsburg | grab a table by a chest on a rug near a leather sofa | https://www.theinfatuation.com/new-york/guides/coffee-shops-nyc-for-doing-work | DEVOCION | 148 GRAND STREET | same | Document gives 148 Grand St for "Devoción"; the cafe row DEVOCION is at 148 GRAND STREET, Brooklyn: the same street address. |  |
| m107-c1477 | review_candidate | PlantShed |  | 📍 PlantShed | https://www.tiktok.com/@wheretoworknyc/photo/7711886795927047438 | PLANTSHED | 555 COLUMBUS AVE | unsure | Caption pins "PlantShed" with no branch; PlantShed has five rows (Columbus Ave, Broadway, Jane St, Prince St, Amsterdam Ave). |  |
| m120-c3695 | auto | Café Maud | East Village | this all-day pizza bar goes from coffee and wifi to cocktails | https://www.tiktok.com/@wheretoworknyc/photo/7709653377285639438 | Café Maud | 132 2nd Ave | same | Post places "Café Maud" in East Village; the cafe row Café Maud is at 132 2nd Ave, Manhattan, in that neighbourhood. |  |
| m601-c1518 | auto | Qahwah House | Upper West Side | With two large floors full of tables for quiet working, reading, or conversation | https://www.westsiderag.com/2025/11/13/perk-up-the-buzz-on-upper-west-side-coffee-spots | QAHWAH HOUSE | 2869 BROADWAY | same | Document gives 2869 Broadway for "Qahwah House"; the cafe row QAHWAH HOUSE is at 2869 BROADWAY, Manhattan: the same street address. |  |
| m205-c4007 | review_suggested | Pause Cafe |  | Pause Cafe Thayer Black cat 9th st espresso (need hotspot) Bcup cafe | https://www.reddit.com/r/NYCbitcheswithtaste/comments/1enfpi7/ | Pause Cafe | 3 Clinton St | same | East Village and LES list names "Pause Cafe"; one row has that name, Pause Cafe at 3 Clinton St, Lower East Side. |  |
| m581-c416 | review_candidate | Capital One Café SoHo | SoHo | There’s free Wi-Fi, plenty of seating and outlets and lots of restrooms. | https://www.ienyc.edu/the-blueprint/best-cafes-soho-study-work | CAPITAL ONE CAFE | 555 BROADWAY | same | Document gives 555 Broadway for "Capital One Café SoHo"; the cafe row CAPITAL ONE CAFE is at 555 BROADWAY, Manhattan: the same street address. |  |
| m593-c829 | auto | Green Lane Coffee | Upper West Side | it sells coffee classics (espresso, drip coffee, latte) as well as special drinks like Cold Brew & Yuzu, Strawberry Foam Matcha, and a drink called “Cinnamon Bun on Ice.” | https://www.westsiderag.com/2025/11/13/perk-up-the-buzz-on-upper-west-side-coffee-spots | GREEN LANE COFFEE | 204 WEST 96 STREET | same | Document gives 204 W 96th St for "Green Lane Coffee"; the cafe row GREEN LANE COFFEE is at 204 WEST 96 STREET, Manhattan: the same street address. |  |
| m261-c616 | auto | Do Not Feed Alligators | West Village | Do Not Feed Alligators in west village | https://www.reddit.com/r/AskNYC/comments/1gwlvb0/ | DO NOT FEED ALLIGATORS | 337 BLEECKER STREET | same | Post places "Do Not Feed Alligators" in West Village; the cafe row DO NOT FEED ALLIGATORS is at 337 BLEECKER STREET, Manhattan, in that neighbourhood. |  |
| m584-c2034 | auto | The Lost Draft | SoHo | It’s also one of the most reliable places in SoHo to get work done. | https://www.ienyc.edu/the-blueprint/best-cafes-soho-study-work | THE LOST DRAFT | 398 BROOME STREET | same | Document gives 398 Broome St for "The Lost Draft"; the cafe row THE LOST DRAFT is at 398 BROOME STREET, Manhattan: the same street address. |  |
| m521-c2238 | review_candidate | The Hungarian Pastry Shop |  | The Hungarian Pastry Shop has been a beloved spot since 1961 | https://theworkingline.com/best-cafes-to-work-in-manhattan-laptop-wifi | T Shop | 247 Elizabeth St | different | Blog names "The Hungarian Pastry Shop" at 1030 Amsterdam Ave; the row is T Shop, a tea shop on Elizabeth St. |  |
| m260-c2281 | review_suggested | Demitasse Coffee & Tea |  | Demitasse Coffee & Tea | https://www.reddit.com/r/AskNYC/comments/1gwlvb0/ | Demitasse Coffee and Tea | 949 Columbus Ave | unsure | Post names only "Demitasse Coffee & Tea"; rows exist on Columbus Ave (this one) and, as "Demitasse", on Forsyth St, and the thread gives no area. |  |
| m688-c2256 | auto | DTUT | Upper East Side | DTUT and Stella & Fly in UES are pretty great. | https://www.reddit.com/r/AskNYC/comments/o6ox37/ | DTUT | 1744 2nd Ave | same | Post says "DTUT and Stella & Fly in UES"; cafe row DTUT is at 1744 2nd Ave, Upper East Side. |  |
| m332-c704 | auto | Eleva Cafe | Greenpoint | Eleva Cafe up north near the Blue Slip buildings (also has food) | https://www.reddit.com/r/Greenpoint/comments/175fct6/ | ELEVA COFFEE | 7 BELL SLIP | same | Post says "Eleva Cafe up north near the Blue Slip buildings"; cafe row ELEVA COFFEE is at 7 Bell Slip, the same waterfront block in Greenpoint. |  |
| m663-c136 | review_suggested | Barnes and Noble cafe | Union Square | Union Square has the Barnes and Noble cafe open a bit later | https://www.reddit.com/r/AskNYC/comments/1s81col/ | BARNES & NOBLE CAFE | 33 EAST 17 STREET | same | Post places "Barnes and Noble cafe" in Union Square; the cafe row BARNES & NOBLE CAFE is at 33 EAST 17 STREET, Manhattan, in that neighbourhood. |  |
| m75-c1201 | auto | Madame Bonte | Upper East Side | Madame Bonte let's you use your laptop and has good drinks | https://www.reddit.com/r/NYCbitcheswithtaste/comments/1hh1wo9/ | MADAME BONTE | 1834 2 AVENUE | unsure | Post names Madame Bonte only as a minute from an old apartment on the UES; the brand has two UES shops (318 E 84th St and 1834 2nd Ave) and nothing says which. |  |
| m428-c1173 | review_candidate | Bowery Lobby Bar |  | Ace Hotel Lobby, Marlton Hotel, Bowery Lobby Bar can all be buzzy on Fridays but laptops won't seem out of place there! | https://www.reddit.com/r/AskNYC/comments/1uzer3w/ | LOBBY COFFEE BAR | 320 PARK AVENUE | different | Post names the "Bowery Lobby Bar" of a hotel; the row is LOBBY COFFEE BAR at 320 Park Avenue in Midtown. |  |
| m391-c2425 | review_candidate | City Coffee Bar | Manhattan Valley | City Coffee Bar in Manhattan Valley is decent | https://www.reddit.com/r/Upperwestside/comments/1m0tdj9/ | City Cafe | 35 W 43rd St | different | Post says "City Coffee Bar in Manhattan Valley" (uptown); the row is City Cafe at 35 W 43rd St in Midtown. |  |
| m206-c1626 | review_candidate | Smør Bakery |  | Early in the morning, try Smør Bakery (gets to be a little packed past 10 AM) | https://www.reddit.com/r/NYCbitcheswithtaste/comments/1enfpi7/ | SMOR BAKERY | 155 POWERS STREET | different | East Village thread (Book Club on 3rd St, Ninth Street Espresso) says "try Smør Bakery", the 437 E 12th St shop (https://www.smorbakerynyc.com/location/smor-bakery/); this row is the Williamsburg shop, 155 Powers Street. |  |
