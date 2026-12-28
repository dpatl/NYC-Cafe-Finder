// Real map positions and names for the one-cafe map tests (task 309), read
// with SELECT only from live `cafes` on 2026-12-28. Of 4,500 cafes with a null
// `match_exclude`, 4,458 have both coordinates, 42 have neither and none has
// only one. All lie in latitude 40.5099..40.9137, longitude -74.2485..-73.7028;
// none is at 0,0. 115 names have non-ASCII characters; lengths are 3 to 76.
// Business names and positions only: no ids, no personal data.

export type SampleCafe = readonly [
  name: string,
  latitude: number,
  longitude: number,
];

/** The odd rows. */
export const EDGE_CAFES: readonly SampleCafe[] = [
  // The southern, western, northern and eastern ends.
  ["THE GRIND COFFEE BAR", 40.509896890658, -74.244064845648],
  ["MAIN STREET COFFEE", 40.510757434807, -74.248502145593],
  ["Dunkin'", 40.913745880127, -73.9089241027832],
  ["YAAAS TEA", 40.751867722884, -73.702815096973],
  // The longest name (a lower-case L stands for a bar) and a shortest one.
  [
    "Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering",
    40.632511138916,
    -74.0272026062012,
  ],
  ["N25", 40.758865217904, -73.830122145402],
  // Accents, curly quotes, ampersands, brackets.
  ["Möge Tee", 40.7286949157715, -74.0003623962402],
  ["260‘S NEW YORK", 40.754810249281, -73.989983809816],
  ["E&A’S BAKE N BREW", 40.700547006598, -73.934214033646],
  [
    "COLLEGE OF MOUNT SAINT VINCENT (Mag's Kitchen)",
    40.912822326386,
    -73.902504292365,
  ],
  // Round coordinates: a whole number, and few decimals.
  ["Luna nueva cafeteria", 40.7166976928711, -74],
  ["Pret A Manger", 40.743185043335, -73.984375],
  // The most digits.
  ["P-street Cafe", 40.6682147979736, -73.9510307312012],
  // Two cafes at one point.
  ["GLORIA JEANS COFFEE", 40.582297419955, -74.169052592685],
  ["GONG CHA", 40.582297419955, -74.169052592685],
];

/** Every 25th id's kind of row, thinned out: ordinary cafes in all boroughs. */
export const ORDINARY_CAFES: readonly SampleCafe[] = [
  ["787 COFFEE", 40.726299732684, -73.98411447017],
  ["BAKE A BAGEL", 40.720870209291, -73.904330230367],
  ["CAFE 77/CAFE CLARA", 40.779581885372, -73.973865131668],
  ["CASA TK", 40.828494299744, -73.88032609931],
  ["DUNKIN' / JIMMY JOHN'S", 40.746674343927, -73.985856346962],
  ["ETNA ESPRESSO BAR", 40.596651523832, -73.976209147963],
  ["HEYTEA @ NYU", 40.730019842949, -73.994183759018],
  ["MOKA & CO.", 40.792273540647, -73.973524262792],
  ["MR LATTE", 40.707503651367, -73.786567068325],
  ["PK&BL", 40.84922355747, -73.854968492705],
  ["SHAGHF", 40.581500348076, -74.111763129075],
  ["STARBUCKS #7378", 40.734696627418, -73.989925503095],
  ["Bartleby’s Cafe", 40.6998882293701, -73.9481964111328],
  ["Qahwah House Coffee - Bayridge", 40.6227188110352, -74.0286521911621],
  ["Dunkin Donuts", 40.7597503662109, -73.7724800109863],
  ["Espresso Heights", 40.8502998352051, -73.934398651123],
];
