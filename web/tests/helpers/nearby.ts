// Task 464: which work-friendly cafes a sheet without work facts must suggest,
// worked out here from the spec and not with `src/lib/public/nearby.ts`, and
// real rows on both sides of the 1,600 m limit. Test-only, no network.
import { publicCafePage } from "@/lib/public/cafe-page";
import { cafeSheet } from "@/lib/public/cafe-sheet";
import type { PublicDataset } from "@/lib/public/data";
import { dataset, searchCafe, type SearchCafe } from "./search-cafes";

export type NearbyFact = "wifi" | "outlets" | "quiet";

/** One suggestion, as the spec lists its parts. */
export interface NearbyCafe {
  id: number;
  /** As shown. */
  name: string;
  /** As on that cafe's own sheet. */
  area: string | null;
  /** The icons of its row: only a confirmed "yes". */
  facts: NearbyFact[];
  distance: string;
}

export const NEARBY = "Work-friendly cafes nearby";

export const EARTH_RADIUS_M = 6_371_000;
export const LIMIT_M = 1_600;
const TENTH_MILE_M = 160.9344;

export const radians = (degrees: number) => (degrees * Math.PI) / 180;

interface Point {
  latitude: number | null;
  longitude: number | null;
}

/** Great-circle distance by the angle between two vectors: a second formula. */
export function metresBetween(from: Point, to: Point): number {
  const vector = ({ latitude, longitude }: Point) => {
    const [lat, lon] = [radians(latitude!), radians(longitude!)];
    return [
      Math.cos(lat) * Math.cos(lon),
      Math.cos(lat) * Math.sin(lon),
      Math.sin(lat),
    ] as const;
  };
  const [a, b, c] = vector(from);
  const [x, y, z] = vector(to);
  const cross = Math.hypot(b * z - c * y, c * x - a * z, a * y - b * x);
  return EARTH_RADIUS_M * Math.atan2(cross, a * x + b * y + c * z);
}

/** Up to the limit, which is just under a mile. */
export function expectedLabel(metres: number): string {
  const tenths = Math.round(metres / TENTH_MILE_M);
  if (tenths === 0) return "less than 0.1 miles away";
  if (tenths === 10) return "about 1 mile away";
  return `about 0.${tenths} miles away`;
}

const ICONS: ReadonlyArray<readonly [subject: RegExp, fact: NearbyFact]> = [
  [/wi-?fi/i, "wifi"],
  [/outlets/i, "outlets"],
  [/noise|quiet/i, "quiet"],
];

/** The spec's whole rule. */
export function expectedNearby(data: PublicDataset, id: number): NearbyCafe[] {
  const page = publicCafePage(data, id);
  if (!page?.location || page.facts.length > 0) return [];
  const from = data.cafes.find((cafe) => cafe.id === id)!;
  return data.cafes
    .filter(
      (cafe) =>
        cafe.id !== id &&
        cafe.work_friendly === true &&
        cafe.match_exclude === null &&
        Number.isFinite(cafe.latitude) &&
        Number.isFinite(cafe.longitude),
    )
    .map((cafe) => ({ cafe, metres: metresBetween(from, cafe) }))
    .filter(({ metres }) => metres <= LIMIT_M)
    .sort((a, b) => a.metres - b.metres || a.cafe.id - b.cafe.id)
    .slice(0, 3)
    .map(({ cafe, metres }) => {
      const { name, area } = cafeSheet(data, cafe.id)!;
      const yes = publicCafePage(data, cafe.id)!.facts.filter(
        ({ tone }) => tone === "yes",
      );
      const facts = ICONS.filter(([subject]) =>
        yes.some((fact) => subject.test(fact.subject)),
      ).map(([, fact]) => fact);
      return {
        id: cafe.id,
        name,
        area,
        facts,
        distance: expectedLabel(metres),
      };
    });
}

/** Criterion 1, as the spec gives it. */
export const FIXTURE_NEARBY: ReadonlyArray<
  readonly [id: number, nearby: readonly number[]]
> = [
  [73, [2562, 611]],
  [142, [20, 24]],
  [434, [24]],
  [463, [20, 24]],
  [568, [24]],
  [1109, [2562, 611]],
  [1172, [611]],
  [1234, [611, 2562]],
  [1987, [20]],
  [2210, [611, 2562]],
];

// Real rows ------------------------------------------------------------------

// Read from `cafes` with read-only selects on 2026-12-29 and 2026-12-31:
// id|name|borough|latitude|longitude|work friendly|match_exclude. The first
// ones share a coordinate; then the pairs of LIVE_EDGE; then cafes whose nearest
// work-friendly cafe is stored in another borough, and names that are odd.
const LIVE_ROWS = `
83|% Arabica|Manhattan|40.758747437799|-73.978692223615|-|-
1766|STARBUCKS COFFEE # 85552|Manhattan|40.758747437799|-73.978692223615|yes|-
2023|THE HUB @ SHEPPARD MULLIN|Manhattan|40.758747437799|-73.978692223615|-|not_a_cafe
130|BAR TORINO|Manhattan|40.754242519519|-73.999390010214|-|-
1663|STARBUCKS COFFEE # 71892|Manhattan|40.754242519519|-73.999390010214|yes|-
1809|STARBUCKS|Manhattan|40.756556290303|-74.003808057183|yes|-
1664|STARBUCKS|Manhattan|40.756556290303|-74.003808057183|yes|-
21|787 COFFEE|Manhattan|40.739890160459|-74.000750594313|yes|-
3387|Oren's Daily Roast Coffees & Teas|Manhattan|40.759220123291|-73.9687232971191|-|-
1776|STARBUCKS|Manhattan|40.762001258823|-73.987361988309|yes|-
1349|NEUHAUS|Manhattan|40.775131202921|-73.98044168523|-|-
1829|STARBUCKS #58851|Manhattan|40.767398121721|-73.9644186293|yes|-
1567|ROSSA CAFE|Manhattan|40.746907966828|-73.988729067654|-|-
1915|STARBUCKS|Manhattan|40.760746417645|-73.983525051517|yes|-
2939|Ruby's Cafe|Manhattan|40.7340412139893|-74.0028114318848|-|-
1662|STARBUCKS|Manhattan|40.743899731938|-73.988978588805|yes|-
3275|Duke Eatery - Park Ave|Manhattan|40.7568817138672|-73.9750175476074|-|-
1724|STARBUCKS (7427)|Manhattan|40.744033578087|-73.983568897664|yes|-
3469|Todosantos Foods|Brooklyn|40.6359596252441|-73.9621315002441|-|-
1757|STARBUCKS COFFEE # 84386|Brooklyn|40.650238844444|-73.959789258476|yes|-
1348|NESPRESSO|Manhattan|40.773227966054|-73.964361345773|-|-
1851|STARBUCKS|Manhattan|40.759519552392|-73.970137000335|yes|-
3213|Buddies Coffee|Manhattan|40.7158145904541|-73.9626693725586|-|-
611|DEVOCION|Brooklyn|40.714799471614|-73.962062415514|yes|-
2652|Devoción|Brooklyn|40.7160568237305|-73.9647178649902|yes|-
4522|High Low|Brooklyn|40.7005825042725|-73.9127235412598|-|-
1831|STARBUCKS|Queens|40.699754901555|-73.911432892008|yes|-
2181|XING FU TANG|Manhattan|40.728682621203|-73.98761728474|-|-
3695|Café Maud|Manhattan|40.7286796569824|-73.9873847961426|yes|-
2487|Java Detour|Manhattan|40.749324798584|-73.9758377075195|-|-
1661|STARBUCKS COFFEE COMPANY #29897|Manhattan|40.749068815335|-73.975681711257|yes|-
`;

export const liveNearby = (): PublicDataset =>
  dataset(
    LIVE_ROWS.trim()
      .split("\n")
      .map((row): SearchCafe => {
        const [id, name, borough, latitude, longitude, friendly, exclude] =
          row.split("|");
        return searchCafe({
          id: Number(id),
          name: name!,
          borough: borough!,
          latitude: Number(latitude),
          longitude: Number(longitude),
          work_friendly: friendly === "yes" ? true : null,
          match_exclude: exclude === "-" ? null : exclude!,
        });
      }),
  );

/** The real pairs closest to the limit, all within 4 cm of it. */
export const LIVE_EDGE: ReadonlyArray<
  readonly [from: number, to: number, isIn: boolean]
> = [
  [3387, 1776, true],
  [1567, 1915, true],
  [2939, 1662, true],
  [3275, 1724, true],
  [1349, 1829, false],
  [130, 21, false],
  [3469, 1757, false],
  [1348, 1851, false],
];
