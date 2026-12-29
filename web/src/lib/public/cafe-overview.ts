// Task 380: the summary facts of one cafe: whether there is enough evidence to
// sum it up, its good and bad points, and how much people liked it, all as data
// from confirmed mentions. Facts and their words come from `cafeFacts`. Pure,
// client safe, the input is not changed.

import { cafeFacts, sayable, type SummaryFact } from "./cafe-summary";
import type { PublicDataset } from "./data";

type Cafe = PublicDataset["cafes"][number];
type Mention = PublicDataset["mentions"][number];

// The evidence floor. Change it here and nowhere else.
const FLOOR_FACTS = 2;
const FLOOR_DOCUMENTS = 2;
/** Opening times say little about a place, so they are not counted. */
const NOT_DESCRIPTIVE: readonly string[] = ["opens", "closes", "open_late"];

export type PointKind = "good" | "bad" | "neither";

const kinds = (
  good: readonly unknown[],
  bad: readonly unknown[],
  neither: readonly unknown[] = [],
): ReadonlyMap<unknown, PointKind> =>
  new Map<unknown, PointKind>([
    ...good.map((value) => [value, "good"] as const),
    ...bad.map((value) => [value, "bad"] as const),
    ...neither.map((value) => [value, "neither"] as const),
  ]);

/**
 * What each stored value says about a cafe. Nothing is guessed from a text or a
 * sentiment. Every `what_to_order` item is also a good point, as a suggestion.
 */
export const POINT_KINDS: Readonly<
  Record<string, ReadonlyMap<unknown, PointKind>>
> = {
  wifi: kinds(["good", "available"], ["none", "unreliable", "weekdays_only"]),
  outlets: kinds(["many", "some"], ["few", "none"]),
  noise: kinds(["quiet"], ["loud"], ["moderate"]),
  crowding: kinds(["usually_empty"], ["packed"], ["busy", "moderate"]),
  seating: kinds(["ample"], ["limited", "very_limited"]),
  laptop_friendly: kinds(["yes"], ["limited", "no"]),
  laptop_policy: kinds(
    ["allowed"],
    ["time_limit", "weekends_no_laptops", "no_laptops"],
  ),
  bathroom: kinds(["yes"], ["no", "customers_only"]),
  open_late: kinds([true], [], [false]),
  food: kinds(["light_menu", "full_menu", "pastries"], ["none"]),
  vibe: kinds(
    [
      "cozy",
      "minimal",
      "bright",
      "aesthetic",
      "study",
      "social",
      "plants",
      "music",
      "historic",
    ],
    [],
    ["dim"],
  ),
  price: kinds([], [], ["$", "$$", "$$$"]),
  seating_types: kinds(
    [],
    [],
    ["bar", "communal_table", "small_tables", "couches", "outdoor", "booths"],
  ),
  wifi_password_required: kinds([], [], [true, false]),
};

export interface Point {
  subject: SummaryFact["subject"];
  /** "mixed" when the sources disagree. */
  kind: "good" | "bad" | "mixed";
  label: string;
  mentionIds: number[];
}

export interface Liking {
  positive: number;
  neutral: number;
  mixed: number;
  negative: number;
  /** No sentiment, or one that is not known. */
  unstated: number;
  total: number;
  wording: string;
}

export interface CafeOverview {
  aboveFloor: boolean;
  /** A mixed point is in `bad` when any of its sides is bad. */
  points: { good: Point[]; bad: Point[] };
  /** Null below the floor. */
  liking: Liking | null;
  /** The facts of a cafe below the floor; empty above it. */
  known: Pick<SummaryFact, "subject" | "label" | "mentionIds">[];
}

/** Enough different facts, from enough different documents. */
export function isAboveFloor(confirmedMentions: readonly Mention[]): boolean {
  const confirmed = confirmedMentions.filter(
    (mention) => !mention.needs_review,
  );
  const facts = new Set(
    confirmed
      .flatMap((mention) => Object.keys(mention.attributes))
      .filter((key) => !NOT_DESCRIPTIVE.includes(key)),
  );
  const documents = new Set(confirmed.map((mention) => mention.document_id));
  return facts.size >= FLOOR_FACTS && documents.size >= FLOOR_DOCUMENTS;
}

/** True when the mention holds a value of this kind about the subject. */
const holds = (
  mention: Mention,
  subject: Point["subject"],
  kind: PointKind,
): boolean =>
  Object.entries(mention.attributes).some(
    ([attribute, { value }]) =>
      (attribute.startsWith("laptop_") ? "laptop" : attribute) === subject &&
      Object.hasOwn(POINT_KINDS, attribute) &&
      POINT_KINDS[attribute]!.get(value) === kind,
  );

/** The point of a subject with one value per mention, if it makes one. */
function pointOf(
  cafe: Pick<Cafe, "id">,
  fact: SummaryFact,
  behind: readonly Mention[],
): Point[] {
  const { subject } = fact;
  const bad = behind.filter((mention) => holds(mention, subject, "bad"));
  const good = behind.filter((mention) => holds(mention, subject, "good"));
  const side = bad.length > 0 ? bad : good;
  if (side.length === 0) return [];
  if (fact.varies) {
    const { label, mentionIds } = fact;
    return [{ subject, kind: "mixed", label, mentionIds }];
  }
  // Worded from its own side only: "busy" must not speak for "packed".
  const own = cafeFacts(cafe, side).find((one) => one.subject === subject)!;
  const kind = bad.length > 0 ? "bad" : "good";
  return [{ subject, kind, label: own.label, mentionIds: own.mentionIds }];
}

/** The mention as if it said only this about the vibe. */
const withVibe = (mention: Mention, value: string[]): Mention => ({
  ...mention,
  attributes: { vibe: { ...mention.attributes.vibe!, value } },
});

/**
 * One point for each vibe, naming only who said it. Bright and dim together are
 * one point on lighting instead.
 */
function vibePoints(
  cafe: Pick<Cafe, "id">,
  fact: SummaryFact,
  behind: readonly Mention[],
): Point[] {
  const said = (vibes: readonly string[]) =>
    behind.filter((mention) => {
      const value = mention.attributes.vibe?.value;
      return Array.isArray(value) && vibes.some((one) => value.includes(one));
    });
  const point = (kind: Point["kind"], vibes: string[]): Point => {
    const holders = said(vibes);
    const [{ label }] = cafeFacts(cafe, [withVibe(holders[0]!, vibes)]) as [
      SummaryFact,
    ];
    const mentionIds = holders.map(({ id }) => id).sort((a, b) => a - b);
    return { subject: "vibe", kind, label, mentionIds };
  };

  const values = fact.values.map(String);
  const disputed = values.includes("bright") && values.includes("dim");
  const good = values.filter(
    (vibe) =>
      POINT_KINDS.vibe!.get(vibe) === "good" &&
      !(disputed && vibe === "bright"),
  );
  return [
    ...good.map((vibe) => point("good", [vibe])),
    ...(disputed ? [point("mixed", ["bright", "dim"])] : []),
  ];
}

/** One suggestion for each item, the most often said first. */
function orderPoints(
  cafe: Pick<Cafe, "id">,
  behind: readonly Mention[],
): Point[] {
  const items = new Map<string, { text: string; mentionIds: Set<number> }>();
  for (const mention of behind) {
    const facts = cafeFacts(cafe, [mention]);
    const fact = facts.find((one) => one.subject === "what_to_order");
    for (const text of sayable(fact?.values ?? [])) {
      const key = text.toLowerCase();
      const item = items.get(key) ?? { text, mentionIds: new Set() };
      // The later in code order, whatever order the mentions come in.
      if (text > item.text) item.text = text;
      item.mentionIds.add(mention.id);
      items.set(key, item);
    }
  }
  return [...items]
    .sort(
      ([a, one], [b, other]) =>
        other.mentionIds.size - one.mentionIds.size || (a < b ? -1 : 1),
    )
    .map(([, { text, mentionIds }]) => ({
      subject: "what_to_order",
      kind: "good",
      label: `Try ${/^the /i.test(text) ? "" : "the "}${text}`,
      mentionIds: [...mentionIds].sort((a, b) => a - b),
    }));
}

function likingOf(confirmed: readonly Mention[]): Liking {
  const count = (sentiment: string) =>
    confirmed.filter((mention) => mention.sentiment === sentiment).length;
  const positive = count("positive");
  const neutral = count("neutral");
  const mixed = count("mixed");
  const negative = count("negative");
  const total = confirmed.length;
  const unstated = total - positive - neutral - mixed - negative;

  const is = (n: number) => (n === 1 ? "is" : "are");
  const wording = [
    `${positive} of ${total} mentions ${is(positive)} positive`,
    mixed > 0 ? `${mixed} ${is(mixed)} mixed` : "",
    neutral > 0 ? `${neutral} ${is(neutral)} neutral` : "",
    negative > 0 ? `${negative} ${is(negative)} negative` : "",
    unstated > 0
      ? `${unstated} ${unstated === 1 ? "does" : "do"} not say either way`
      : "",
  ]
    .filter(Boolean)
    .join(", ");
  return { positive, neutral, mixed, negative, unstated, total, wording };
}

/**
 * The summary facts of one cafe. Mentions that need review and mentions of
 * another cafe are ignored.
 */
export function cafeOverview(
  cafe: Pick<Cafe, "id">,
  confirmedMentions: readonly Mention[],
): CafeOverview {
  const confirmed = confirmedMentions.filter(
    (mention) => mention.cafe_id === cafe.id && !mention.needs_review,
  );
  const facts = cafeFacts(cafe, confirmed);
  const points = facts.flatMap((fact) => {
    const behind = confirmed.filter(({ id }) => fact.mentionIds.includes(id));
    if (fact.subject === "vibe") return vibePoints(cafe, fact, behind);
    if (fact.subject === "what_to_order") return orderPoints(cafe, behind);
    return pointOf(cafe, fact, behind);
  });
  // A mixed point is bad when one of its mentions holds a bad value.
  const isBad = ({ kind, subject, mentionIds }: Point) =>
    kind === "bad" ||
    (kind === "mixed" &&
      confirmed.some(
        (mention) =>
          mentionIds.includes(mention.id) && holds(mention, subject, "bad"),
      ));
  const aboveFloor = isAboveFloor(confirmed);
  return {
    aboveFloor,
    points: {
      good: points.filter((point) => !isBad(point)),
      bad: points.filter(isBad),
    },
    liking: aboveFloor ? likingOf(confirmed) : null,
    known: aboveFloor
      ? []
      : facts.map(({ subject, label, mentionIds }) => ({
          subject,
          label,
          mentionIds,
        })),
  };
}
