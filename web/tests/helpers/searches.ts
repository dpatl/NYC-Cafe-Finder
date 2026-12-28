// Task 280: real text for the search parser tests (src/lib/search/parse.test.ts).
// Test-only. Read with read-only selects on 2026-12-28. Business names and
// place names only: no people, handles, quotes or addresses.

export interface NamedSearch {
  search: string;
  /** Chip labels, in order. */
  labels: string[];
  text: string[];
}

const row = (
  search: string,
  labels: string[],
  text: string[],
): NamedSearch => ({
  search,
  labels: text.length > 0 ? [...labels, `Name: ${text.join(" ")}`] : labels,
  text,
});

/**
 * `cafes.name` values whose words collide with the parser's keywords, fillers
 * or places, with what the spec makes of each. That "Flower Power" is a wish
 * for outlets is an accepted limit of the spec, not a mistake here.
 */
export const COLLIDING_NAMES: readonly NamedSearch[] = [
  // Wish words.
  row("WORK CAFE", ["Laptop friendly"], []),
  row("THE PLUG", ["Outlets"], []),
  row("INTERNET AND COFFEE", ["Wi-Fi"], []),
  row("Sandy's Internet Coffee Shop", ["Wi-Fi"], ["sandys"]),
  row("Flower Power Coffee House Nyc", ["Outlets"], ["flower", "house"]),
  row("Three Seat Espresso", ["Seating"], ["three", "espresso"]),
  // Half of a phrase is not the phrase.
  row("Wi Cafe & Wine Bar", [], ["wi", "wine", "bar"]),
  row("ESPRESSO ME", [], ["espresso", "me"]),
  row("YU & ME BOOKS", [], ["yu", "me", "books"]),
  row("HERE & NOW", [], ["here", "now"]),
  row("NOW OR NEVER COFFEE", [], ["now", "never"]),
  // A negation word with no wish after it is an ordinary word.
  row("NO CHEWING ALLOWED", [], ["no", "chewing", "allowed"]),
  row("NO STRESS COFFEE", [], ["no", "stress"]),
  row("Not Just Chocolate", [], ["not", "just", "chocolate"]),
  row("Pennylane No.2", [], ["pennylane", "no", "2"]),
  row("NO MORE CAFE", [], ["no", "more"]),
  // Near me, and "near" alone.
  row("COFFEE NEAR ME", ["Near me"], []),
  row(
    "SUNY MARITIME NEXT TO THE LIBRARY (NEAR PARKING LOT 11)",
    [],
    ["suny", "maritime", "next", "library", "parking", "lot", "11"],
  ),
  // Places.
  row("The Village Luncheonette", ["Greenwich Village"], ["luncheonette"]),
  row("Tous Les Jours", ["Lower East Side"], ["tous", "jours"]),
  row("Slate Cafe NoMad", ["NoMad"], ["slate"]),
  row("CASITA OF BK", ["Brooklyn"], ["casita"]),
  row("Caffe Bene - East Village", ["East Village"], ["caffe", "bene"]),
  row(
    "The Greats of Craft - LIC Waterfront",
    ["Long Island City"],
    ["greats", "craft", "waterfront"],
  ),
  row(
    "LIBRARY BAR AT SHERATON NEW YORK TIMES SQUARE",
    ["Midtown"],
    ["library", "bar", "sheraton"],
  ),
  // Filler words, "new york" as a pair only, and "new" alone.
  row("Best Coffee Shop", [], []),
  row("LANDMARK CAFE/NEW YORK GIFTS", [], ["landmark", "gifts"]),
  row("3rd Place From the Sun", [], ["3rd", "sun"]),
  row("Cafe 1 of a Kind", [], ["1", "kind"]),
  row("SUPER NICE COFFEE AND BAKERY", [], ["super", "bakery"]),
  row("輝記小炒皇New Bay Pkwy Cafe", [], ["new", "bay", "pkwy"]),
  // Not ASCII.
  row("Café", [], []),
  row("Devoción", [], ["devocion"]),
  row("G’s Café", [], ["gs"]),
  row("Central Perk ᴿᴾ", [], ["central", "perk", "rp"]),
  row(
    "Pueblo Querido Coffee Roasters Café de Colombia",
    [],
    ["pueblo", "querido", "roasters", "de", "colombia"],
  ),
];

/** Other `cafes.name` values: longest, shortest, not ASCII, and a random part. */
export const CAFE_NAMES: readonly string[] = `
Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering
KINGSBREW COFFEE COMPANY (KINGSBOURGH COMMUNITY COLLEGE)
LICENSE TO CHILL / JOE MERCHANT'S COFFEE & PROVISIONS
COLUMBIA UNIVERSITY BAKER ATHLETICS COMPLEX, STAND #3
CHA CHA MATCHA (LOCATED INSIDE MOYNIHAN TRAIN HALL)
Grand Central Coffee Shop, 155 E. 51St, New York
Bluestone Lane Coffee Shop - Financial District
THE BISTRO (COURTYARD BY MARRIOTT TIMES SQUARE)
OBSCURE COFFEE ROASTERS / BUSHWICK COMEDY CLUB
AMY'S BREAD (CAFE AT NEW YORK PUBLIC LIBRARY)
NA
N25
?TEA
茶水站
Pâté
Twins Dumpling King 孖宝饼屋
Jenjudan NYC - 珍煮丹 紐約
SH·NY Space
260‘S NEW YORK
Larry’s Cà Phê
Julie & … Coffee and Juice
Möge Tee 愿茶
BÀO Tea House
D’Caribbean Cafe
Café Kitsuné Boerum Hill
Bluestone Lane Upper West Side Café
Willburg Café
Citizen of Soho - A Breakfast Restaurant & Cafe
Knave At The Parker New York
BROOKLYN ROASTING COFFEE BAR (PWC)
West Greenwich Village
Little Ruby's Murray Hill
Mitea Forest Hills
Dear Mama East Harlem
Chelsea Piers Sports Center Cafe and Sushi Bar
Parkside Coffee Shop
5TH AVENUE TERRACE (2ND FLOOR)
STARBUCKS COFFEE #70726
STARBUCKS COFFEE # 65421
DUNKIN' / 'BASKIN ROBBINS
The Landing @ Industry City
Academy at Coffee Project NY
CAPITAL ONE THE BRONX
Good Morning Brooklyn
CHAOTIC GOOD CAFE
The Avenue Cafe NYC
FLY ME TO THE MOON
DO NOT FEED ALLIGATORS
NOT AS BITTER
ME-DO DESSERTS
NO FILTER COFFEE
NO PLATES COFFEE
Coffee Spot Cafe
Bistro Market Place
`
  .trim()
  .split("\n");

/**
 * `cafe_mentions.location_hint` values: how sources write a place, including
 * ones the place list does not know and one that is a street.
 */
export const LOCATION_HINTS: readonly string[] = [
  ..."Bed Stuy|Bed-Stuy|Bedford-Stuyvesant|Brooklyn Bridge Park".split("|"),
  ..."Brooklyn Navy Yard|Columbus Circle|Coney Island Ave|DUMBO".split("|"),
  ..."FiDi|Grand Central|Hell's Kitchen|Hunters Point|Kensington".split("|"),
  ..."LES|LIC|Lincoln Terrace Park|Lower Manhattan|Manhattan West".split("|"),
  ..."Middle Village|Midtown West|North Williamsburg|Nomad|Parkside".split("|"),
  ..."Prospect Lefferts Gardens|Rockefeller Center|Seaport|Soho".split("|"),
  ..."St. George|Theater District|Time Out Market|Times Square|UES".split("|"),
  ..."Washington Square Park|West Harlem|Williamsburg|Staten Island".split("|"),
];
