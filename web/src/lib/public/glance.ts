// Task 363: everything a result row says about a cafe, as data. Words and
// choices: web/README.md, "At a glance". Pure, client safe, the input is not
// changed.

import { mentionsByCafe } from "../data/derive";
import {
  neighborhoodOf,
  type Neighborhood,
  type Place,
} from "../search/places";
import {
  cafeFacts,
  sayable,
  summaryLine,
  type FactTone,
  type SummaryFact,
} from "./cafe-summary";
import type { PublicDataset } from "./data";
import { photoOf, type CafePhoto } from "./links";

type Cafe = PublicDataset["cafes"][number];
type Mention = PublicDataset["mentions"][number];

export interface GlanceFact {
  subject: "wifi" | "outlets" | "noise" | "food";
  label: string;
  tone: FactTone;
  /** Sources disagree. */
  varies: boolean;
}

export interface CafeGlance {
  id: number;
  name: string;
  /** A neighborhood or borough, never the street address. */
  area: string | null;
  facts: GlanceFact[];
  summary: string | null;
  mentions: { count: number; label: string } | null;
  photo: CafePhoto | null;
}

/**
 * Which linked mentions the count includes: confirmed ones (owner, 2026-12-29).
 * Change this line to count others. Facts and the summary stay confirmed only.
 * The mentions timeline (task 368) lists the same ones.
 */
export const counted = (mention: Mention) => !mention.needs_review;

const MAX_ITEMS = 2;

function areaOf(cafe: Cafe, asked: readonly Neighborhood[]): string | null {
  const neighborhood = neighborhoodOf(cafe, asked);
  if (neighborhood) return neighborhood.name;
  return cafe.borough?.trim() ? cafe.borough : null;
}

/**
 * How much food there is when a mention says so, else up to two items to try,
 * shortest first as in the summary line.
 */
function foodOf(facts: readonly SummaryFact[]): GlanceFact | null {
  const menu = facts.find((fact) => fact.subject === "food");
  if (menu) {
    const { label, tone, varies } = menu;
    return { subject: "food", label, tone, varies };
  }
  const order = facts.find((fact) => fact.subject === "what_to_order");
  // Texts that are the same once tidied are one item.
  const items = new Map(
    sayable(order?.values ?? []).map((item) => [item.toLowerCase(), item]),
  );
  if (!order || items.size === 0) return null;
  const named = [...items.values()].slice(0, MAX_ITEMS).join(", ");
  return {
    subject: "food",
    label: `To order: ${named}`,
    tone: order.tone,
    varies: false,
  };
}

/** Wi-Fi, outlets, noise, food, in that order; unknown ones are left out. */
function rowFacts(facts: readonly SummaryFact[]): GlanceFact[] {
  const ruled = (["wifi", "outlets", "noise"] as const).flatMap((subject) => {
    const fact = facts.find((one) => one.subject === subject);
    if (!fact) return [];
    const { label, tone, varies } = fact;
    return [{ subject, label, tone, varies }];
  });
  const food = foodOf(facts);
  return food ? [...ruled, food] : ruled;
}

/**
 * One entry for each of `cafeIds`, in that order (an id asked for twice is
 * given twice). Unknown and match-excluded cafes are left out. `askedPlaces`
 * are the places the search named.
 */
export function cafeGlances(
  data: PublicDataset,
  cafeIds: readonly number[],
  askedPlaces: readonly Place[],
): CafeGlance[] {
  const cafes = new Map(data.cafes.map((cafe) => [cafe.id, cafe]));
  const linked = mentionsByCafe(data);
  const asked = askedPlaces.filter((place) => place.kind === "neighborhood");

  return cafeIds.flatMap((id) => {
    const cafe = cafes.get(id);
    if (cafe === undefined || cafe.match_exclude !== null) return [];
    const mentions = linked.get(id) ?? [];
    // cafeFacts reads the confirmed ones only.
    const facts = cafeFacts(cafe, mentions);
    const count = mentions.filter(counted).length;
    return {
      id,
      name: cafe.name,
      area: areaOf(cafe, asked),
      facts: rowFacts(facts),
      summary: summaryLine(cafe, facts),
      mentions:
        count > 0
          ? { count, label: count === 1 ? "1 mention" : `${count} mentions` }
          : null,
      photo: photoOf(data, id),
    };
  });
}
