// Task 450: every eligible cafe for the home page, small enough to send to the
// browser once. Empty fields are left out. Pure, client safe, the input is not
// changed.

import type { PublicDataset } from "../public/data";
import { displayName } from "../public/display-name";
import { cafeGlances } from "../public/glance";
import type { Wish } from "../search/parse";
import { rankCafes } from "../search/search";

export interface HomeCafe {
  id: number;
  /** As shown. */
  name: string;
  /** With `address`, for matching typed words only; never shown. */
  storedName: string;
  address?: string;
  /** A neighborhood's name, else the borough's. */
  area?: string;
  latitude: number | null;
  longitude: number | null;
  workFriendly?: true;
  /** The wishes whose verdict is "yes". */
  wishes?: Wish[];
  summary?: string;
}

/** Five decimals are about a metre. */
const rounded = (degrees: number | null) =>
  degrees === null ? null : Math.round(degrees * 1e5) / 1e5;

/** All eligible cafes, in the order of a search that asks for nothing. */
export function homeCafes(data: PublicDataset): HomeCafe[] {
  const ranked = rankCafes(
    data.cafes.filter((cafe) => cafe.match_exclude === null),
    data.mentions,
    [],
  );
  // One entry per ranked cafe, in the same order: none of them is excluded.
  const glances = cafeGlances(
    data,
    ranked.map(({ cafe }) => cafe.id),
    [],
  );
  return ranked.map(({ cafe, verdicts }, index) => {
    const { area, summary } = glances[index]!;
    const wishes = (Object.keys(verdicts) as Wish[]).filter(
      (wish) => verdicts[wish].verdict === "yes",
    );
    return {
      id: cafe.id,
      name: displayName(cafe.name),
      storedName: cafe.name,
      ...(cafe.address?.trim() ? { address: cafe.address } : {}),
      ...(area !== null ? { area } : {}),
      latitude: rounded(cafe.latitude),
      longitude: rounded(cafe.longitude),
      ...(cafe.work_friendly === true ? { workFriendly: true } : {}),
      ...(wishes.length > 0 ? { wishes } : {}),
      ...(summary !== null ? { summary } : {}),
    };
  });
}
