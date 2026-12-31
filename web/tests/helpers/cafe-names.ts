// Names and places of real cafes for the label under the open pin (task 465),
// read from live `cafes` (eligible: 4,500 rows, names 3 to 76 characters, none
// blank) on 2026-12-31: the longest, the shortest, those with other scripts,
// accents, "&" or doubled spaces, names many cafes share, cafes at one place,
// and a random part. Business names only, as stored.
import type { PublicMapGeoJson } from "@/components/map/public-map";
import { displayName } from "@/lib/public/display-name";
import { deepFreeze } from "./rows";

export type NamedRow = [id: number, name: string, lng: number, lat: number];

/** 76 characters: the longest name there is. */
export const LONGEST: NamedRow = [
  2541,
  "Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering",
  -74.0272026062012,
  40.632511138916,
];

export const NAMED_ROWS: NamedRow[] = [
  LONGEST,
  [
    1035,
    "KINGSBREW COFFEE COMPANY (KINGSBOURGH COMMUNITY COLLEGE)",
    -73.934899899994,
    40.578489686498,
  ],
  [
    532,
    "COLUMBIA UNIVERSITY BAKER ATHLETICS COMPLEX, STAND #3",
    -73.915805630187,
    40.871922776589,
  ],
  [
    1156,
    "LICENSE TO CHILL / JOE MERCHANT'S COFFEE & PROVISIONS",
    -73.987832579315,
    40.7548402337,
  ],
  [
    1644,
    "ST JOHN'S UNIVERSITY LIBRARY CAFE (St.Augustine Hall)",
    -73.790333193132,
    40.722181430104,
  ],
  [452, "CHE", -73.928985859787, 40.682527190454],
  [1086, "KYO", -73.832839584121, 40.760551748505],
  [1335, "N25", -73.830122145402, 40.758865217904],
  [2615, "茶水站", -73.7675437927246, 40.7565288543701],
  [3164, "Rex", -73.9870223999023, 40.7198219299316],
  [7, "260‘S NEW YORK", -73.989983809816, 40.754810249281],
  [593, "DAWN’S TIL DUSK", -73.990658802524, 40.703332228404],
  [695, "E&A’S BAKE N BREW", -73.934214033646, 40.700547006598],
  [1116, "L'AVION CAFÉ", -73.947967262133, 40.781252857262],
  [2217, "BAMcafé", -73.9777374267578, 40.686653137207],
  [
    2439,
    "Eataly Caffè - Rockefeller Center",
    -73.9808921813965,
    40.7589359283447,
  ],
  [2459, "秦記桂林米粉 & In Cha印茶", -74.0117797851562, 40.6365833282471],
  [2510, "Central Perk ᴿᴾ", -73.9686050415039, 40.7865352630615],
  [2534, "Yu Lin Tea 御麟茶", -73.8825073242188, 40.741569519043],
  [2600, "Möge Tee", -74.0003623962402, 40.7286949157715],
  [2652, "Devoción", -73.9647178649902, 40.7160568237305],
  [4429, "Kávé Espresso Bar", -73.928783416748, 40.7048778533936],
  [4458, "El Rincón  Naranjaleño", -73.8621635437012, 40.7495098114014],
  [1690, "STARBUCKS-BAYPLAZA MALL", -73.830429747919, 40.865905409786],
  [2254, "Sobol Bedford-stuyvesant", -73.9493217468262, 40.6791477203369],
  [14, "5C CAFE & CULTURAL CENTER", -73.979771636457, 40.722810450571],
  [433, "CHA &", -73.989275295386, 40.716732072667],
  [595, "DAYGLOW / NITEGLOW", -73.930842404432, 40.703588974701],
  [1844, "STARBUCKS COFFEE #29719", -73.983300663024, 40.677009015168],
  [2670, "Billy's Cafe, Deli, & Pub", -73.8055992126465, 40.69753074646],
  [20, "787 COFFEE", -73.988616941783, 40.727304852292],
  [21, "787 COFFEE", -74.000750594313, 40.739890160459],
  [25, "787 COFFEE", -73.98411447017, 40.726299732684],
  // One and the same place, three times.
  [44, "ABUELITA & RILU", -73.950970033793, 40.729518198733],
  [1135, "LE CHALET DU TERROIR", -73.950970033793, 40.729518198733],
  [83, "% Arabica", -73.978692223615, 40.758747437799],
  [2062, "The Weather Room", -73.978692223615, 40.758747437799],
  [358, "CAFE GRUMPY", -73.978692223615, 40.758747437799],
  [114, "AUNTEA JENNY", -73.832253763433, 40.759535331184],
  [1338, "NAISNOW TEA & BAKERY", -73.832253763433, 40.759535331184],
  // At random.
  [1970, "TEAMAKERS", -73.98345224546, 40.690826232689],
  [4612, "The Roasting Room by Buunni", -73.8882598876953, 40.8112945556641],
  [3492, "Blank Street Coffee", -73.9941749572754, 40.6815757751465],
  [2184, "XING FU TANG", -73.82959983144, 40.758441749858],
  [3509, "Dunkin'", -73.990665435791, 40.6867370605469],
  [1329, "MR. WISH", -73.829772836947, 40.709296905008],
  [1467, "PHYSICAL GRAFFITEA", -73.984882698356, 40.727405977264],
  [461, "CHOCK FULL O' NUTS", -73.961050832086, 40.62520137634],
  [2751, "Cafe miomio / Bar Mutsumi", -74.0064315795898, 40.7266807556152],
  [180, "BK CAMPUS EATS", -73.952666980781, 40.631752761677],
  [
    762,
    "FORDHAM POD EXPRESS AT KEATING HALL",
    -73.889533661913,
    40.860726736162,
  ],
  [2474, "Swick2", -73.9255523681641, 40.7565536499023],
  [3023, "roamlic", -73.9387092590332, 40.751537322998],
  [3351, "Breakfast by Salt's Cure", -74.0044403076172, 40.7311401367188],
];

/** The rows as the home gives them to the map: names as they are shown. */
export function namedPins(rows: readonly NamedRow[]): PublicMapGeoJson {
  return deepFreeze({
    type: "FeatureCollection",
    features: rows.map(([id, name, lng, lat], at) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lng, lat] },
      properties: { id, name: displayName(name), workFriendly: at % 2 === 0 },
    })),
  });
}
