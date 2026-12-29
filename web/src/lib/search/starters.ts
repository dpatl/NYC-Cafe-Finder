// Task 334: the "Good places to start" list of an empty search. Only cafes we
// know something good about, a chain once, spread over neighborhoods. Pure,
// client safe, the input is not changed.

import type { PublicDataset } from "../public/data";
import { neighborhoodOf } from "./places";
import { foldName, rankCafes, type SearchResult } from "./search";

const MOST = 12;

/** `chain` is not a public column; the caller adds it to the rows it has. */
type StarterData = Pick<PublicDataset, "mentions"> & {
  cafes: ReadonlyArray<
    PublicDataset["cafes"][number] & { chain?: string | null }
  >;
};

export function goodPlacesToStart(data: StarterData): SearchResult[] {
  const chains = new Map(data.cafes.map(({ id, chain }) => [id, chain]));
  const candidates = rankCafes(
    data.cafes.filter((cafe) => cafe.match_exclude === null),
    data.mentions,
    [],
  )
    .filter(
      ({ tier, verdicts }) =>
        tier === 1 &&
        Object.values(verdicts).some(({ verdict }) => verdict === "yes"),
    )
    .map((result) => {
      const { id, name, borough } = result.cafe;
      return {
        result,
        chain: foldName(chains.get(id) || name),
        area: neighborhoodOf(result.cafe)?.name ?? `borough:${borough}`,
      };
    });

  const taken = new Set<SearchResult>();
  const usedChains = new Set<string>();
  const perArea = new Map<string, number>();
  // One cafe per area first, then a second one if there is room.
  for (const allowed of [1, 2]) {
    for (const { result, chain, area } of candidates) {
      const inArea = perArea.get(area) ?? 0;
      if (taken.size === MOST) break;
      if (inArea >= allowed || usedChains.has(chain)) continue;
      taken.add(result);
      usedChains.add(chain);
      perArea.set(area, inArea + 1);
    }
  }
  return [...taken];
}
