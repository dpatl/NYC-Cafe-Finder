// Task 308: what the public cafe page says about one cafe: one verdict per
// subject, what is unknown, and a safe website link. No quotes, sources or
// counts. Task 312 adds the opening hours lines and one credited photo. Pure,
// client safe, the input is not changed.

import { isOnMap } from "../map/map";
import type { Wish } from "../search/parse";
import { verdictsFor, type Verdict } from "../search/search";
import { VALUE_LABELS, WORDING } from "../search/wording";
import type { PublicDataset } from "./data";
import {
  photoOf,
  websiteLink,
  type CafePhoto,
  type WebsiteLink,
} from "./links";

export interface CafeFact {
  subject: string;
  label: string;
  tone: "yes" | "partly" | "no" | "varies";
}

export interface PublicCafePage {
  id: number;
  name: string;
  place: { address?: string; borough?: string; zipcode?: string };
  website: WebsiteLink | null;
  location: { latitude: number; longitude: number } | null;
  facts: CafeFact[];
  noInfoOn: string[];
  /** The stored opening hours, one line per ";" part, wording unchanged. */
  hours: string[] | null;
  photo: CafePhoto | null;
}

/** The page's subjects in order, each with the search wish it comes from. */
const SUBJECTS: ReadonlyArray<readonly [Wish, string]> = [
  ["laptop", "working here"],
  ["wifi", WORDING.wifi.subject],
  ["outlets", WORDING.outlets.subject],
  ["quiet", WORDING.quiet.subject],
  ["seating", WORDING.seating.subject],
];

function factOf(
  subject: string,
  wish: Wish,
  { verdict, varies, value }: Verdict,
): CafeFact | null {
  if (verdict === "unknown") return null;
  const label = verdictLabel(wish, { verdict, varies, value });
  return { subject, label, tone: varies ? "varies" : verdict };
}

/** What a known verdict is called, here and in the cafe summary (task 362). */
export function verdictLabel(
  wish: Wish,
  { verdict, varies, value }: Verdict,
): string {
  if (verdict === "unknown" || varies) {
    return `Reports vary on ${WORDING[wish].subject}`;
  }
  return VALUE_LABELS.get(value) ?? WORDING[wish][verdict];
}

function hoursOf(raw: string | null | undefined): PublicCafePage["hours"] {
  const lines = (raw ?? "")
    .split(";")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  return lines.length > 0 ? lines : null;
}

function placeOf(
  cafe: PublicDataset["cafes"][number],
): PublicCafePage["place"] {
  const place: PublicCafePage["place"] = {};
  for (const key of ["address", "borough", "zipcode"] as const) {
    const part = cafe[key];
    if (part?.trim()) place[key] = part;
  }
  return place;
}

/** Null for an unknown or match-excluded cafe. */
export function publicCafePage(
  data: PublicDataset,
  id: number,
): PublicCafePage | null {
  const cafe = data.cafes.find((other) => other.id === id);
  if (cafe === undefined || cafe.match_exclude !== null) return null;

  const confirmed = data.mentions.filter(
    (mention) => mention.cafe_id === id && !mention.needs_review,
  );
  // work_friendly is left out here: the page says it as a fact of its own, and
  // never says "no" from it alone.
  const verdicts = verdictsFor({ work_friendly: null }, confirmed);

  const facts: CafeFact[] = [];
  const unknown: string[] = [];
  for (const [wish, subject] of SUBJECTS) {
    const before = facts.length;
    let fact = factOf(subject, wish, verdicts[wish]);
    if (wish === "laptop" && cafe.work_friendly === true) {
      facts.push({ subject, label: "Work friendly", tone: "yes" });
      // A plain "yes" would say the same thing twice.
      if (fact?.tone === "yes") fact = null;
    }
    if (fact) facts.push(fact);
    if (facts.length === before) unknown.push(subject);
  }

  return {
    id: cafe.id,
    name: cafe.name,
    place: placeOf(cafe),
    website: websiteLink(cafe.website),
    location: isOnMap(cafe)
      ? { latitude: cafe.latitude, longitude: cafe.longitude }
      : null,
    facts,
    noInfoOn: unknown,
    hours: hoursOf(cafe.opening_hours),
    photo: photoOf(data, id),
  };
}
