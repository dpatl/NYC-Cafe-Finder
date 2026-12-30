// Task 460: everything the cafe sheet says about one cafe, in one model, built
// from the public cafe page and the cafe summary. No quotes, sources, counts or
// mention ids. Rules: web/README.md, "Cafe sheet". Pure, client safe, the input
// is not changed.

import { neighborhoodOf } from "../search/places";
import { WORDING } from "../search/wording";
import { cafeOverview, type CafeOverview, type Point } from "./cafe-overview";
import {
  publicCafePage,
  type CafeFact,
  type PublicCafePage,
} from "./cafe-page";
import type { PublicDataset } from "./data";
import { displayAddress } from "./display-address";
import { displayName } from "./display-name";

type Subject = Point["subject"];

export interface SheetPoint {
  subject: Subject;
  label: string;
}

export interface SheetFact extends SheetPoint {
  /** Only for a "yes" about Wi-Fi, outlets or quiet. */
  icon: "wifi" | "outlets" | "quiet" | null;
  tone: CafeFact["tone"] | "neutral";
}

export interface CafeSheet {
  id: number;
  name: string;
  /** The neighborhood, else the borough. */
  area: string | null;
  address: string | null;
  location: PublicCafePage["location"];
  website: PublicCafePage["website"];
  hours: PublicCafePage["hours"];
  photo: PublicCafePage["photo"];
  /** Null without an address and without coordinates. */
  directions: { google: string; apple: string } | null;
  summary: string[];
  likes: SheetPoint[];
  complaints: SheetPoint[];
  goodToKnow: SheetFact[];
  enoughForSummary: boolean;
}

/** The page's subjects under the names the summary gives them. */
const SUBJECT_OF: ReadonlyMap<string, Subject> = new Map<string, Subject>([
  ["working here", "laptop"],
  [WORDING.wifi.subject, "wifi"],
  [WORDING.outlets.subject, "outlets"],
  [WORDING.quiet.subject, "noise"],
  [WORDING.seating.subject, "seating"],
]);

const ICONS: ReadonlyMap<Subject, SheetFact["icon"]> = new Map<
  Subject,
  SheetFact["icon"]
>([
  ["wifi", "wifi"],
  ["outlets", "outlets"],
  ["noise", "quiet"],
]);

function addressLine({
  address,
  borough,
  zipcode,
}: PublicCafePage["place"]): string | null {
  if (address === undefined) return null;
  const zip = zipcode?.trim();
  // Without a borough the row can be in New Jersey, so no state is named.
  const rest = borough
    ? [borough.trim(), zip ? `NY ${zip}` : "NY"]
    : [zip ?? ""];
  return [displayAddress(address.trim()), ...rest].filter(Boolean).join(", ");
}

function directionsTo(
  name: string,
  address: string | null,
  location: PublicCafePage["location"],
): CafeSheet["directions"] {
  const destination = address
    ? `${name}, ${address}`
    : location && `${location.latitude},${location.longitude}`;
  if (!destination) return null;
  const google = new URLSearchParams({ api: "1", destination });
  const apple = new URLSearchParams({ daddr: destination });
  return {
    google: `https://www.google.com/maps/dir/?${google}`,
    apple: `https://maps.apple.com/?${apple}`,
  };
}

/** The first of each label, leaving out those already said. */
function unsaid<T extends SheetPoint>(
  points: readonly T[],
  said: Set<string>,
): T[] {
  return points.filter(({ label }) => {
    if (said.has(label)) return false;
    said.add(label);
    return true;
  });
}

const fact = (
  subject: Subject,
  label: string,
  tone: SheetFact["tone"],
): SheetFact => ({
  subject,
  label,
  icon: tone === "yes" ? (ICONS.get(subject) ?? null) : null,
  tone,
});

function pointsOf(
  facts: readonly CafeFact[],
  overview: CafeOverview,
): Pick<CafeSheet, "likes" | "complaints" | "goodToKnow"> {
  const points =
    overview.kind === "summary" ? [...overview.good, ...overview.bad] : [];
  const said = new Set<string>();
  const ofKind = (kind: Point["kind"]) =>
    points
      .filter((point) => point.kind === kind)
      .map(({ subject, label }) => ({ subject, label }));
  const likes = unsaid(ofKind("good"), said);
  const complaints = unsaid(ofKind("bad"), said);

  const told = new Set([...likes, ...complaints].map(({ subject }) => subject));
  const liked = new Set(likes.map(({ subject }) => subject));
  const onPage = facts.map(({ subject, label, tone }) =>
    fact(SUBJECT_OF.get(subject)!, label, tone),
  );
  // "Work friendly" says more than a laptop complaint, so only a like covers it.
  const notTold = onPage.filter(({ subject, label }) =>
    label === "Work friendly" ? !liked.has(subject) : !told.has(subject),
  );
  const mixed = ofKind("mixed").map(({ subject, label }) =>
    fact(subject, label, "varies"),
  );
  // Below the floor, the known facts the page has no subject for. `known` does
  // not carry `varies`, so a disagreement is recognised by its label starting
  // with "Reports vary". This depends on the summary's wording, which tasks 384,
  // 387 and 388 change.
  const covered = new Set(onPage.map(({ subject }) => subject));
  const others = (overview.kind === "not-enough" ? overview.known : [])
    .filter(({ subject }) => !covered.has(subject))
    .map(({ subject, label }) =>
      fact(
        subject,
        label,
        label.startsWith("Reports vary") ? "varies" : "neutral",
      ),
    );

  return {
    likes,
    complaints,
    goodToKnow: unsaid([...notTold, ...mixed, ...others], said),
  };
}

/** Null for an unknown or match-excluded cafe. */
export function cafeSheet(data: PublicDataset, id: number): CafeSheet | null {
  const page = publicCafePage(data, id);
  const overview = cafeOverview(data, id);
  const cafe = data.cafes.find((other) => other.id === id);
  if (!page || !overview || !cafe) return null;

  const name = displayName(page.name);
  const address = addressLine(page.place);
  const summary =
    overview.kind === "summary"
      ? overview.sentences.map(({ text }) => text)
      : [];

  return {
    id: page.id,
    name,
    area: neighborhoodOf(cafe)?.name ?? page.place.borough ?? null,
    address,
    location: page.location,
    website: page.website,
    hours: page.hours,
    photo: page.photo,
    directions: directionsTo(name, address, page.location),
    summary,
    ...pointsOf(page.facts, overview),
    enoughForSummary: summary.length > 0,
  };
}
