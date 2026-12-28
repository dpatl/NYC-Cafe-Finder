// Task 311: opening routes, reading served pages and real odd cafes for the
// tests of the public cafe page (tests/cafe-page.test.tsx,
// tests/admin-cafe-route.test.tsx, tests/smoke.test.ts). Test-only.
import type { ReactElement } from "react";
import type { Cafe, Dataset } from "../../src/lib/data/types";
import { webPath } from "./repo";
import { cafeRow } from "./rows";

export type SearchParams = Record<string, string | string[] | undefined>;

export interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}

export interface CafeRoute {
  default: (props: PageProps) => ReactElement | Promise<ReactElement>;
  generateMetadata?: (props: PageProps, parent: Promise<unknown>) => unknown;
  dynamic?: unknown;
}

export type Answer =
  | { kind: "page"; element: ReactElement }
  | { kind: "redirect" }
  | { kind: "not found" };

export const propsFor = (id: string, search: SearchParams = {}): PageProps => ({
  params: Promise.resolve({ id }),
  searchParams: Promise.resolve(search),
});

/** A cafe route's module. `folder` is its folder under `src/app`. */
export async function loadRoute(folder: string): Promise<CafeRoute> {
  // The path is in a variable so that a missing file fails these tests only.
  const file = webPath("src", "app", ...folder.split("/"), "[id]", "page.tsx");
  return (await import(/* @vite-ignore */ file)) as CafeRoute;
}

/**
 * What a route answers. Next's own `redirect()` and `notFound()` run: both
 * throw an error whose `digest` holds what the server answers.
 */
export async function ask(
  folder: string,
  id: string,
  search: SearchParams = {},
): Promise<Answer> {
  const page = (await loadRoute(folder)).default;
  try {
    return { kind: "page", element: await page(propsFor(id, search)) };
  } catch (error) {
    const digest = String((error as { digest?: unknown }).digest);
    if (digest === "NEXT_HTTP_ERROR_FALLBACK;404") return { kind: "not found" };
    if (digest.startsWith("NEXT_REDIRECT;")) return { kind: "redirect" };
    throw error;
  }
}

/** Address segments that are not a cafe id as we write it. */
export const NOT_CANONICAL = [
  "abc",
  "0739",
  "0",
  "",
  " ",
  " 739",
  "739 ",
  "-739",
  "+739",
  "739.0",
  "7e2",
  "0x2e3",
  "739abc",
  "７３９",
  "739\u200b",
  "7\u03013",
  "☕",
  "//example.test",
  "739/../../map",
  "739?view=source",
  "739%3Fview=source",
  "__proto__",
  "9007199254740992", // One past the largest safe id.
];

// Reading served HTML --------------------------------------------------------

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#x27": "'",
  "#39": "'",
};

export const decodeEntities = (html: string): string =>
  html.replace(
    /&(amp|lt|gt|quot|#x27|#39);/g,
    (_all, name: string) => ENTITIES[name]!,
  );

const oneSpace = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The text of an HTML part, without tags. */
export const plainText = (html: string): string =>
  oneSpace(decodeEntities(html.replace(/<[^>]*>/g, "")));

/**
 * Everything a response says, unescaped: the HTML, and the script data that
 * Next sends in pieces (a quote in it is escaped twice, and may be cut in two).
 */
export function everythingServed(raw: string): string {
  const pieces = [
    ...raw.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\[\s\S])*")\]\)/g),
  ].map((match) => JSON.parse(match[1]!) as string);
  const data = pieces.join("");
  const unescaped = data.replace(
    /\\(?:u[0-9a-fA-F]{4}|["\\/bfnrt])/g,
    (escape) => JSON.parse(`"${escape}"`) as string,
  );
  return oneSpace(`${decodeEntities(raw)}\n${data}\n${unescaped}`);
}

/** The quotes, sources and people of a dataset, which no page may show. */
export function secretsOf(data: Dataset): string[] {
  const texts = [
    ...data.mentions.flatMap(({ attributes, evidence }) => [
      ...Object.values(attributes).map((entry) => entry.evidence),
      evidence,
    ]),
    ...data.documents.flatMap(({ url, title }) => [url, title]),
    ...data.creators.flatMap((creator) => [
      creator.name,
      creator.tiktok_handle,
      creator.instagram_handle,
      creator.youtube_handle,
    ]),
  ];
  return [
    ...new Set(
      texts
        .map((text) => oneSpace(text ?? ""))
        // Some quotes are only the name of the cafe.
        .filter(
          (text) =>
            text !== "" && !data.cafes.some(({ name }) => name.includes(text)),
        ),
    ),
  ];
}

/** The secrets found in `text` as whole words: a creator is called "Ana". */
export function leakedIn(text: string, secrets: readonly string[]): string[] {
  return secrets.filter((secret) => {
    if (!text.includes(secret)) return false;
    const literal = secret.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<!\\w)${literal}(?!\\w)`).test(text);
  });
}

// Real cafes -----------------------------------------------------------------

type OddCafe = Pick<
  Cafe,
  | "id"
  | "name"
  | "address"
  | "borough"
  | "zipcode"
  | "website"
  | "latitude"
  | "longitude"
>;

const odd = (
  id: number,
  name: string,
  [address, borough, zipcode]: [string | null, string | null, string | null],
  website: string | null,
  [latitude, longitude]: [number, number] | [null, null],
): OddCafe => ({
  id,
  name,
  address,
  borough,
  zipcode,
  website,
  latitude,
  longitude,
});

/**
 * Rows of `cafes` that a page could trip over, read with a read-only select
 * on 2026-12-28: the longest and shortest names, accents, curly quotes, "&",
 * "%", two spaces, the longest addresses, and each missing column.
 */
export const ODD_LIVE_CAFES: readonly Cafe[] = [
  odd(
    2541,
    "Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering",
    ["7309 3rd Ave", "Brooklyn", "11209"],
    "cheesecakedivanyc.com",
    [40.632511138916, -74.0272026062012],
  ),
  odd(
    1335,
    "N25",
    ["135-37 40 ROAD", "Queens", "11354"],
    null,
    [40.758865217904, -73.830122145402],
  ),
  odd(
    1547,
    "REX",
    ["864 10 AVENUE", "Manhattan", "10019"],
    "twitter.com/RexCoffeeNYC",
    [40.768844081943, -73.988739781731],
  ),
  odd(
    7,
    "260‘S NEW YORK",
    ["260 WEST 39 STREET", "Manhattan", "10018"],
    null,
    [40.754810249281, -73.989983809816],
  ),
  odd(
    695,
    "E&A’S BAKE N BREW",
    ["54 NOLL STREET", "Brooklyn", "11206"],
    "eanabrews.com",
    [40.700547006598, -73.934214033646],
  ),
  odd(
    1116,
    "L'AVION CAFÉ",
    ["338 EAST 92 STREET", "Manhattan", "10128"],
    null,
    [40.781252857262, -73.947967262133],
  ),
  odd(
    4458,
    "El Rincón  Naranjaleño",
    ["103-18 Roosevelt Ave", "Queens", "11368"],
    null,
    [40.7495098114014, -73.8621635437012],
  ),
  odd(
    83,
    "% Arabica",
    ["30 ROCKEFELLER PLAZA", "Manhattan", "10112"],
    null,
    [40.758747437799, -73.978692223615],
  ),
  odd(
    4143,
    "Starbucks",
    [
      "HMS Host - Terminal one JFK Airport Buil, Central Terminal Area",
      "Queens",
      "11430",
    ],
    "starbucks.com",
    [40.642936706543, -73.7907600402832],
  ),
  odd(
    4321,
    "Starbucks",
    [
      "378 Avenue Of The Americas (6th & Wave, Rly (Waverly Place))",
      "Manhattan",
      "10011",
    ],
    null,
    [40.7330932617188, -73.9999351501465],
  ),
  odd(
    2745,
    "Kahlua's Cafe-Restaurant",
    ["20 3rd Ave", "Manhattan", "10003-5511"],
    "grubhub.com/restaurant/Kahlua's-Cafe-21-17-3rd-Ave-New-York/91294",
    [40.7295894622803, -73.989673614502],
  ),
  // No address: with a map only, and with a website too.
  odd(
    2243,
    "Sorrento Espresso Bar",
    [null, "Brooklyn", "11214"],
    null,
    [40.6119480133057, -73.9976501464844],
  ),
  odd(
    2386,
    "Blank Street Coffee",
    [null, "Brooklyn", "11201"],
    "blankstreet.com",
    [40.6880722045898, -73.9893646240234],
  ),
  // No borough, no zip code, no coordinates.
  odd(407, "CAFFEINE UNDERGROUND", ["447 CENTRAL AVE", null, "07307"], null, [
    null,
    null,
  ]),
  odd(
    431,
    "CENTRAL PARK TENNIS SNACK BAR",
    ["0 WEST 96 STREET", "Manhattan", null],
    null,
    [null, null],
  ),
  odd(
    161,
    "BIRCH COFFEE",
    ["134 1/2 EAST 62 STREET", "Manhattan", "10065"],
    null,
    [null, null],
  ),
].map((cafe) => cafeRow(cafe));
