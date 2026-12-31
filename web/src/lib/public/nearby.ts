// Task 464: the work-friendly cafes near a cafe that has no work facts, for its
// sheet. Rules: web/README.md, "Cafe sheet". No quotes, sources or counts.
// Pure, client safe, the input is not changed.

import { distanceMeters } from "../geo";
import { isOnMap } from "../map/map";
import { neighborhoodOf } from "../search/places";
import { WORDING } from "../search/wording";
import { publicCafePage } from "./cafe-page";
import type { PublicDataset } from "./data";
import { displayName } from "./display-name";

type Icon = "wifi" | "outlets" | "quiet";

export interface NearbyCafe {
  id: number;
  name: string;
  /** The neighborhood, else the borough. */
  area: string | null;
  /** Only what is a confirmed "yes". */
  facts: Icon[];
  distance: string;
}

/** A straight line, not a walk: it can cross water. */
const LIMIT_M = 1_600;
const MOST = 3;
const TENTH_MILE_M = 160.9344;

const ICONS: ReadonlyMap<string, Icon> = new Map<string, Icon>([
  [WORDING.wifi.subject, "wifi"],
  [WORDING.outlets.subject, "outlets"],
  [WORDING.quiet.subject, "quiet"],
]);

function distanceLabel(metres: number): string {
  const tenths = Math.round(metres / TENTH_MILE_M);
  if (tenths === 0) return "less than 0.1 miles away";
  return `about ${tenths / 10} ${tenths === 10 ? "mile" : "miles"} away`;
}

/**
 * Up to three, nearest first, then by id. Empty when the cafe is unknown, not
 * eligible, without coordinates or has a work fact of its own.
 */
export function nearbyWorkCafes(data: PublicDataset, id: number): NearbyCafe[] {
  const viewed = data.cafes.find((cafe) => cafe.id === id);
  if (viewed === undefined || !isOnMap(viewed)) return [];
  if (publicCafePage(data, id)?.facts.length !== 0) return [];

  return data.cafes
    .flatMap((cafe) => {
      if (cafe.id === id || cafe.work_friendly !== true || !isOnMap(cafe)) {
        return [];
      }
      const metres = distanceMeters(viewed, cafe);
      return metres <= LIMIT_M ? [{ cafe, metres }] : [];
    })
    .sort((a, b) => a.metres - b.metres || a.cafe.id - b.cafe.id)
    .slice(0, MOST)
    .map(({ cafe, metres }) => {
      const borough = cafe.borough?.trim() ? cafe.borough : null;
      return {
        id: cafe.id,
        name: displayName(cafe.name),
        area: neighborhoodOf(cafe)?.name ?? borough,
        facts: publicCafePage(data, cafe.id)!.facts.flatMap(
          ({ subject, tone }) => {
            const icon = tone === "yes" ? ICONS.get(subject) : undefined;
            return icon ? [icon] : [];
          },
        ),
        distance: distanceLabel(metres),
      };
    });
}
