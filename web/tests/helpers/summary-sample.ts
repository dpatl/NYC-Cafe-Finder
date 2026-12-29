// Task 362: the vocabulary and the cafes of the summary line tests
// (src/lib/public/cafe-summary.test.ts). Test-only.
//
// LIVE_SHAPES was read from `cafe_mentions` with a read-only select on
// 2026-12-29: which stored values real cafes hold together, one object per
// confirmed mention. No cafe, quote or source is named. Free text is made up:
// the numbers are the lengths of the stored texts (longest item 37, longest
// best_times 37).
import type { PublicDataset } from "../../src/lib/public/data";

export type Value =
  PublicDataset["mentions"][number]["attributes"][string]["value"];
export type Values = Readonly<Record<string, Value>>;

/** Enum values of vocabulary v2 (pipeline/extract/vocab.py). */
export const ENUMS: Readonly<Record<string, readonly string[]>> = {
  laptop_friendly: ["yes", "limited", "no"],
  laptop_policy: ["allowed", "time_limit", "weekends_no_laptops", "no_laptops"],
  wifi: ["none", "available", "good", "unreliable", "weekdays_only"],
  outlets: ["none", "few", "many", "some"],
  seating: ["very_limited", "limited", "ample"],
  noise: ["quiet", "moderate", "loud"],
  crowding: ["usually_empty", "moderate", "busy", "packed"],
  price: ["$", "$$", "$$$"],
  food: ["none", "pastries", "light_menu", "full_menu"],
  bathroom: ["yes", "no", "customers_only"],
};
export const ENUM_LISTS: Readonly<Record<string, readonly string[]>> = {
  seating_types: [
    "bar",
    "communal_table",
    "small_tables",
    "couches",
    "outdoor",
    "booths",
  ],
  vibe: [
    "cozy",
    "minimal",
    "bright",
    "dim",
    "aesthetic",
    "study",
    "social",
    "plants",
    "music",
    "historic",
  ],
};
export const BOOLS = ["wifi_password_required", "open_late"] as const;
/** The rest of the vocabulary: an integer, a text and a list of texts. */
export const FREE = [
  "time_limit_minutes",
  "best_times",
  "what_to_order",
] as const;
export const NOT_DESCRIPTIVE = ["opens", "closes"] as const;

/** Every enum and boolean value, each as the only value of a mention. */
export const SINGLES: readonly Values[] = [
  ...Object.entries(ENUMS).flatMap(([key, values]) =>
    values.map((value) => ({ [key]: value })),
  ),
  ...Object.entries(ENUM_LISTS).flatMap(([key, values]) =>
    values.map((value) => ({ [key]: [value] })),
  ),
  ...BOOLS.flatMap((key) => [{ [key]: true }, { [key]: false }]),
];

export const LONG_ITEM =
  "zucchini marzipan focaccia with rhubarb jam and pepper honey";
export const LONG_WORD = "z".repeat(60);

export const NOUNS: ReadonlyArray<readonly [string, string]> = [
  ["coffee", "Coffee shop"],
  ["bubble_tea", "Bubble tea shop"],
  ["tea", "Tea shop"],
  ["bakery", "Bakery"],
  ["bagel_donut", "Bagel and donut shop"],
  ["matcha", "Matcha cafe"],
  ["juice", "Juice bar"],
];

type Shape = readonly [
  category: string | null,
  ...mentions: Array<Record<string, Value>>,
];

const yes = { laptop_friendly: "yes" };
const LIVE_SHAPES: readonly Shape[] = [
  [
    "coffee",
    {
      laptop_policy: "time_limit",
      laptop_friendly: "limited",
      time_limit_minutes: 120,
    },
    { vibe: ["bright"], what_to_order: [9] },
    { vibe: ["bright"], wifi: "available", outlets: "some", ...yes },
    { what_to_order: [26, 14] },
    { wifi: "available", outlets: "some", open_late: false },
    { wifi: "good", outlets: "some" },
  ],
  [
    null,
    { noise: "quiet", ...yes },
    { vibe: ["bright"], open_late: false, ...yes },
    { vibe: ["cozy"] },
    {
      wifi: "available",
      outlets: "some",
      open_late: false,
      seating_types: ["communal_table"],
    },
  ],
  [
    "coffee",
    { open_late: true },
    { outlets: "few", crowding: "packed", best_times: 24 },
    { vibe: ["cozy"] },
    { vibe: ["social"] },
    { wifi: "available", outlets: "some" },
  ],
  [
    "coffee",
    { bathroom: "yes" },
    { crowding: "busy" },
    { what_to_order: [11, 14, 12] },
    { wifi: "none" },
    { wifi: "none" },
  ],
  [
    "coffee",
    { seating: "limited" },
    { seating: "limited" },
    { seating: "very_limited" },
    { what_to_order: [15] },
  ],
  [
    null,
    {
      vibe: ["cozy", "bright"],
      wifi: "available",
      outlets: "many",
      open_late: true,
    },
    {
      vibe: ["plants"],
      wifi: "available",
      noise: "moderate",
      outlets: "many",
      seating_types: ["couches", "small_tables"],
      wifi_password_required: true,
      ...yes,
    },
  ],
  [
    null,
    { food: "light_menu", outlets: "few", seating: "ample", open_late: false },
    { seating: "ample", seating_types: ["small_tables", "communal_table"] },
    { wifi: "good", outlets: "many", ...yes },
  ],
  [
    "coffee",
    { wifi: "good", outlets: "some", seating_types: ["outdoor"], ...yes },
    { wifi: "unreliable", noise: "quiet", bathroom: "yes", ...yes },
    { wifi: "unreliable", seating: "ample", ...yes },
  ],
  [
    null,
    { wifi: "good", outlets: "many", seating_types: ["communal_table"] },
    { wifi: "weekdays_only", ...yes },
  ],
  [
    "coffee",
    { laptop_friendly: "limited" },
    { vibe: ["cozy", "plants", "bright"] },
    { wifi: "available", best_times: 37, laptop_friendly: "limited" },
  ],
  [
    "coffee",
    { seating_types: ["outdoor"], laptop_friendly: "limited" },
    { vibe: ["cozy"], wifi: "unreliable" },
  ],
  [
    "coffee",
    { laptop_friendly: "limited" },
    { ...yes },
    { noise: "quiet", what_to_order: [15] },
  ],
  [
    null,
    { food: "pastries", vibe: ["cozy"], wifi: "available", ...yes },
    {
      seating: "ample",
      laptop_policy: "time_limit",
      time_limit_minutes: 90,
      ...yes,
    },
  ],
  [
    null,
    { vibe: ["cozy"], wifi: "available", ...yes },
    { vibe: ["dim"], seating: "ample", open_late: true, ...yes },
  ],
  [
    "coffee",
    { seating: "ample", ...yes },
    { vibe: ["music"], wifi: "none", outlets: "many", open_late: false },
  ],
  ["coffee", { noise: "loud" }, { price: "$$$" }],
  ["coffee", { what_to_order: [10, 25] }, { what_to_order: [18, 23] }],
  ["coffee", { laptop_friendly: "limited" }, { open_late: true }],
  ["coffee", { crowding: "busy" }, { seating_types: ["outdoor"] }],
  [
    "coffee",
    {
      wifi: "good",
      seating: "ample",
      open_late: true,
      laptop_policy: "weekends_no_laptops",
    },
  ],
  [
    null,
    {
      vibe: ["historic"],
      seating: "limited",
      open_late: true,
      seating_types: ["small_tables"],
    },
  ],
  [
    "coffee",
    { outlets: "many", crowding: "packed", seating_types: ["outdoor"] },
  ],
  [null, { food: "light_menu", outlets: "few", crowding: "usually_empty" }],
  ["coffee", { wifi: "none", outlets: "none", bathroom: "yes" }],
  ["coffee", { wifi: "none", seating: "limited", ...yes }],
  ["coffee", { vibe: ["cozy", "minimal", "plants"], what_to_order: [8, 22] }],
  ["coffee", { seating: "limited", seating_types: ["communal_table", "bar"] }],
  [null, { food: "full_menu", price: "$$", what_to_order: [20] }],
  ["coffee", { laptop_policy: "no_laptops", laptop_friendly: "no" }],
  ["coffee", { laptop_policy: "no_laptops" }],
  [null, { open_late: true, laptop_friendly: "no" }],
  ["juice", { open_late: false, ...yes }],
  ["matcha", { vibe: ["aesthetic"], what_to_order: [16] }],
  ["tea", { what_to_order: [19, 18, 4] }],
  [null, { noise: "quiet", crowding: "busy" }],
  ["coffee", { open_late: false, best_times: 22 }],
  ["coffee", { noise: "quiet", best_times: 29 }],
  ["coffee", { what_to_order: [37, 15] }],
  ["coffee", { what_to_order: [36] }],
  ["coffee", { what_to_order: [6] }],
  ["coffee", { crowding: "packed" }],
  [null, { noise: "loud" }],
  [null, { laptop_friendly: "limited" }],
];

/** A made-up text of exactly `length` characters. */
function madeUp(length: number, nth = 0): string {
  const syllables = "lumo tavira reko pinazu belto ".repeat(4);
  return syllables
    .slice(nth * 5, nth * 5 + length)
    .trim()
    .padEnd(length, "a");
}

export interface SummaryCafe {
  category: string | null;
  mentions: Values[];
}

export const liveShapes = (): SummaryCafe[] =>
  LIVE_SHAPES.map(([category, ...mentions]) => ({
    category,
    mentions: mentions.map((stored) => {
      const values: Record<string, Value> = { ...stored };
      if (Array.isArray(stored.what_to_order)) {
        values.what_to_order = stored.what_to_order.map((length, nth) =>
          madeUp(Number(length), nth),
        );
      }
      if (typeof stored.best_times === "number") {
        values.best_times = madeUp(stored.best_times);
      }
      return values;
    }),
  }));
