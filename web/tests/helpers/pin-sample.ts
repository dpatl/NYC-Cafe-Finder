// Places of real cafes for the pin tests (task 456), read from live `cafes`
// (eligible, with coordinates: 4,458 rows) on 2026-12-30. Ids and coordinates
// are as stored; no names were copied. In the whole table 60 places are shared
// by 2 to 4 cafes, and 338 pairs of different places are under 20 m apart, so
// pins that partly cover each other are common.
import type { PublicMapGeoJson } from "@/components/map/public-map";
import { deepFreeze } from "./rows";

export type PinRow = [id: number, lng: number, lat: number];

/** Cafe 739 and the eleven nearest to it: a cluster at most zooms. */
export const AROUND_739: PinRow[] = [
  [739, -73.982976838292, 40.744843196627],
  [2337, -73.9827117919922, 40.744987487793],
  [3417, -73.9831047058105, 40.7443466186523],
  [1575, -73.982157596819, 40.744925415014],
  [1841, -73.982377550239, 40.74563908714],
  [1724, -73.983568897664, 40.744033578087],
  [2498, -73.9834823608398, 40.7438259124756],
  [3069, -73.9813346862793, 40.7447376251221],
  [3716, -73.9846534729004, 40.7453289031982],
  [1268, -73.983398726189, 40.746254066103],
  [2301, -73.9847259521484, 40.745454788208],
  [1363, -73.983550287385, 40.746317217454],
];

/** Four cafes stored at one and the same place. */
export const SAME_PLACE: PinRow[] = [83, 358, 1766, 2062].map((id) => [
  id,
  -73.978692223615,
  40.758747437799,
]);

/** The lowest and highest ids, and the farthest west, south, east and north. */
export const EDGES: PinRow[] = [
  [1, -73.900775787977, 40.651512194519],
  [4648, -73.9966888427734, 40.6804904937744],
  [1212, -74.248502145593, 40.510757434807],
  [2018, -74.244064845648, 40.509896890658],
  [2019, -74.244064845648, 40.509896890658],
  [2188, -73.702815096973, 40.751867722884],
  [2509, -73.9089241027832, 40.913745880127],
];

/** Different places 0.3 m and 8 m apart. */
export const NEAR_PAIRS: [PinRow, PinRow][] = [
  [
    [444, -73.827599171276, 40.760184431586],
    [1324, -73.827602780999, 40.760184437009],
  ],
  [
    [612, -73.9864502245, 40.701514769798],
    [3476, -73.9863548278809, 40.7015037536621],
  ],
];

export const LIVE_ROWS: PinRow[] = [
  ...AROUND_739,
  ...SAME_PLACE,
  ...EDGES,
  ...NEAR_PAIRS.flat(),
];

/** The rows as the map gets them; every other cafe is work friendly. */
export function pinsAt(rows: PinRow[]): PublicMapGeoJson {
  return deepFreeze({
    type: "FeatureCollection",
    features: rows.map(([id, lng, lat], at) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lng, lat] },
      properties: { id, name: `Cafe ${id}`, workFriendly: at % 2 === 0 },
    })),
  });
}
