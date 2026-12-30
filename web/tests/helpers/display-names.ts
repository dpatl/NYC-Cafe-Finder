// Task 450: names for the display-name and home-cafes tests. Test-only.
//
// Read from `cafes` with read-only selects on 2026-12-30. Business names only.

/** One live name and the form a person would write. */
export interface NameCase {
  id: number;
  stored: string;
  expected: string;
}

// The first 100 eligible all-capitals names in the order of md5(id::text), so
// the draw is random but repeatable:
//   select id, name from cafes where match_exclude is null
//     and name = upper(name) and name ~ '[A-Z]'
//   order by md5(id::text) limit 100
const SAMPLE_ROWS = `
1970|TEAMAKERS|Teamakers
363|CAFE HERE|Cafe Here
168|BIRCH COFFEE|Birch Coffee
2081|TIGER SUGAR|Tiger Sugar
1994|THE BLACK FLAMINGO|The Black Flamingo
2184|XING FU TANG|Xing Fu Tang
610|DEVOCION|Devocion
1164|LITTLE FLOWER CAFE|Little Flower Cafe
381|CAFE NUBE|Cafe Nube
348|CAFE COLMADO|Cafe Colmado
833|GREENHILL COFFEE|Greenhill Coffee
138|BARNES & NOBLE CAFE|Barnes & Noble Cafe
899|HEYTEA|Heytea
1195|LULU'S BAKERY|Lulu's Bakery
2045|THE OMA|The Oma
1283|MISS DU'S TEA SHOP|Miss Du's Tea Shop
2113|URBAN BACKYARD|Urban Backyard
433|CHA &|Cha &
1700|STARBUCKS|Starbucks
1329|MR. WISH|Mr. Wish
550|COTTI COFFEE|Cotti Coffee
1024|KAIGO COFFEE ROOM|Kaigo Coffee Room
2176|WORLD BEAN|World Bean
1467|PHYSICAL GRAFFITEA|Physical Graffitea
890|HENRY'S LOCAL|Henry's Local
134|BARNARD COLLEGE - MILSTEIN CENTER PEETS COFFEE|Barnard College - Milstein Center Peets Coffee
245|BLUE BOTTLE COFFEE|Blue Bottle Coffee
841|GREGORY'S COFFEE|Gregory's Coffee
2121|VANILLA GORILLA CAFE|Vanilla Gorilla Cafe
27|787 COFFEE|787 Coffee
195|BLACK STAR VINYL|Black Star Vinyl
461|CHOCK FULL O' NUTS|Chock Full O' Nuts
63|AMELIE CAFE|Amelie Cafe
252|BLUE BOTTLE COFFEE|Blue Bottle Coffee
1019|JUN'S MACARON & GELATO CAFE|Jun's Macaron & Gelato Cafe
1950|SWEETLEAF COFFEE ROASTERS|Sweetleaf Coffee Roasters
1089|LA BURDICK CHOCOLATE|LA Burdick Chocolate
339|CAFE BOSSA|Cafe Bossa
933|HUNGRY GHOST|Hungry Ghost
180|BK CAMPUS EATS|BK Campus Eats
1911|STARBUCKS|Starbucks
595|DAYGLOW / NITEGLOW|Dayglow / Niteglow
367|CAFE JOYEUX|Cafe Joyeux
2048|THE PASTRY BOX|The Pastry Box
629|DUNKIN DONUTS|Dunkin Donuts
1792|STARBUCKS|Starbucks
1338|NAISNOW TEA & BAKERY|Naisnow Tea & Bakery
1799|STARBUCKS|Starbucks
744|FIFTH SQUARE|Fifth Square
2109|UNDER PRESSURE|Under Pressure
384|CAFE SUSANNE|Cafe Susanne
1895|STARBUCKS|Starbucks
2021|THE HIDEOUT|The Hideout
1909|STARBUCKS COFFEE COMPANY|Starbucks Coffee Company
221|BLANK STREET|Blank Street
269|BOBA WHALE|Boba Whale
896|HEYTEA|Heytea
1077|KUNGFU TEA|Kungfu Tea
158|BIBIMBAP HOUSE|Bibimbap House
1428|PALOMA COFFEE & BAKERY|Paloma Coffee & Bakery
126|BAKER'S RECOVERY|Baker's Recovery
1997|THE CAFE AT ARTSHACK|The Cafe at Artshack
1830|STARBUCKS #7358|Starbucks #7358
762|FORDHAM POD EXPRESS AT KEATING HALL|Fordham Pod Express at Keating Hall
580|CYPRESS CAFE & BAR|Cypress Cafe & Bar
1844|STARBUCKS COFFEE #29719|Starbucks Coffee #29719
1593|SEMICOLON|Semicolon
2049|THE PLUG|The Plug
2205|ZELMA'S CAFFE|Zelma's Caffe
310|BUSY BEE COFFEE|Busy Bee Coffee
1460|PETEE'S CAFE|Petee's Cafe
60|AMANO BROOKLYN|Amano Brooklyn
1795|STARBUCKS COFFEE COMPANY|Starbucks Coffee Company
521|COFFEE RX ROASTERS|Coffee Rx Roasters
1583|SANTUARIO CAFE|Santuario Cafe
1021|KAFFE ARE|Kaffe Are
594|DAY DRINKS CHELSEA|Day Drinks Chelsea
1632|SOJOURNER COFFEE|Sojourner Coffee
163|BIRCH COFFEE|Birch Coffee
249|BLUE BOTTLE COFFEE|Blue Bottle Coffee
889|HEKATE'S CAFE & ELIXIR LOUNGE|Hekate's Cafe & Elixir Lounge
1914|STARBUCKS|Starbucks
689|DUNKIN DONUTS|Dunkin Donuts
713|EMBRIAGO COFFEE|Embriago Coffee
2072|THINK COFFEE|Think Coffee
278|BONTREE|Bontree
119|AVENUE S CAFE|Avenue S Cafe
1532|RED & BLACK CAFE|Red & Black Cafe
1289|MOA COFFEE|Moa Coffee
723|ESPRESSO ME|Espresso Me
196|BLANK STREET COFFEE|Blank Street Coffee
510|COFFEE PRINCESS|Coffee Princess
590|DANIEL'S COFFEE AND MORE|Daniel's Coffee and More
597|DEAR COFFEE|Dear Coffee
682|DUNKIN PC 364658|Dunkin PC 364658
1677|STARBUCKS COFFEE #48170|Starbucks Coffee #48170
2000|THE CARNEGIE CIGAR CLUB AND LOUNGE|The Carnegie Cigar Club and Lounge
1016|JULIEAT'S BUBBLE TEA & DESSERT CAFE|Julieat's Bubble Tea & Dessert Cafe
208|BLANK STREET|Blank Street
2029|THE KOVA|The Kova
`;

export const CAPITALS_SAMPLE: readonly NameCase[] = SAMPLE_ROWS.trim()
  .split("\n")
  .map((row) => {
    const [id, stored, expected] = row.split("|");
    return { id: Number(id), stored: stored!, expected: expected! };
  });

/**
 * The names of the sample a simple rule may get wrong. Listed, not chased:
 * "LA" is initials here and an article in "LA CABRA"; "PC" is a store code.
 */
export const KNOWN_MISSES: readonly string[] = [
  "LA BURDICK CHOCOLATE",
  "DUNKIN PC 364658",
];

/** Live all-capitals names picked for being odd, for the sweeps. */
export const ODD_CAPITALS: readonly string[] = `
:3 COFFEE
:3COFFEE
? TEA
260‘S NEW YORK
104-01 FOSTER AVENUE COFFEE SHOP(UPS)
18.5 GRAM COFFEE
3RD FLOOR COFFEE BAR
5C CAFE & CULTURAL CENTER
5TH AVENUE TERRACE (2ND FLOOR)
A'MORE CAFFE
A-FRAME CAFE (ARC'TERYX)
A-OK CAFE BY ARITZIA
ALL AMERICAN BAGEL BARISTA II
AMY'S BREAD (CAFE AT NEW YORK PUBLIC LIBRARY)
ARTXNYC
AURA D'OR
AZALEA CAFE NYC
BAZU! BY SUPERWOW COFFEE
BONSAII CAFE
CASITA OF BK
CHE
COLUMBIA UNIVERSITY BAKER ATHLETICS COMPLEX, STAND #3
CREMA BK
CUPPA TEA (PH 1C)
D & P 44TH FLOOR COFFEE BAR/MARKET
D'AMICO COFFEE
DAWN’S TIL DUSK
DEII CIBAO COFFEE SHOP
DTUT
DUNKIN / MICHAEL H. OLLIS FERRY BOATS TAVERN
DUNKIN' / 'BASKIN ROBBINS
E&A'S BAKE N BREW
E&A’S BAKE N BREW
ESPRESSO BAR ,,TIGER"
F1RST NYC
GONG CHA SKYVIEW LLC
HEYTEA @ NYU
I'MILKY
INTELLIGENTSIA COFFEE (TWA HOTEL)
KINGSBREW COFFEE COMPANY (KINGSBOURGH COMMUNITY COLLEGE)
KYO
L'AVION CAFÉ
L.M CAFE
LA K'FETERIA
LICENSE TO CHILL / JOE MERCHANT'S COFFEE & PROVISIONS
LO-FI CAFE
M.A.C.C.
MILLE-FEUILLE
MOKAFÉ
MOLLY’S COFFEE HOUSE
MOODY'S 52ND FLOOR COFFEE BAR
N25
NYC BREAKFAST CAFFE
NYC FILM LAB
ONETWOONE CAFÉ
PANERA, LLC
PERK COFFEE 2ND AVE
PK&BL
PRATT INSTITUTE HIGGINS HALL(STUDIO GRIND)
RBC NYC
ROAST&CO
SIP + CO
STARBUCKS COFFEE#54771
STARBUCKS-BAYPLAZA MALL
SUNY MARITIME NEXT TO THE LIBRARY (NEAR PARKING LOT 11)
SUR 1ST CAFE
T.O.L.K. ART & COFFEE
TAP NYC
THE LE LABO CAFE OF WILLIAMSBURG BROOKLYN N.Y.C
TSAOCAA / BBQ CHICKEN
XOCO-LATTE BUSHWICK
`
  .trim()
  .split("\n");

/** Live names that must come back exactly as stored. */
export const KEPT_AS_STORED: readonly string[] = `
Café Miguel
Black Cat LES
BAMcafé
Dunkin'
G’S coffee shop
G’s Café
33 Captains’ Cafe
Bartleby’s Cafe
Eataly Caffè - Rockefeller Center
Central Perk ᴿᴾ
ST JOHN'S UNIVERSITY LIBRARY CAFE (St.Augustine Hall)
Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering
Grand Central Coffee Shop, 155 E. 51St, New York
Larry’s Cà Phê
Càphê Đen
Möge Tee
Lēna Coffee&Wine
Château Le Woof
85°C Bakery Cafe
秦記桂林米粉 & In Cha印茶
Yu Lin Tea 御麟茶
Apnar Cha Ghor আপনার চা ঘর
茶水站
灵魂密室
`
  .trim()
  .split("\n");
