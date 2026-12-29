// Task 284: the results in ranked order, as one list: a card for each cafe of
// tier 1, then a ruled row for each of the others.

import type { Wish } from "@/lib/search/parse";
import type { Place } from "@/lib/search/places";
import type { SearchResult } from "@/lib/search/search";
import { ResultCard } from "./result-card";
import { ResultRow } from "./result-row";

interface ResultListProps {
  results: SearchResult[];
  wishes: Wish[];
  /** The places named in the search. */
  places: Place[];
}

export function ResultList({ results, wishes, places }: ResultListProps) {
  if (results.length === 0) return null;
  const firstRow = results.findIndex(({ tier }) => tier !== 1);

  return (
    <ol id="results" className="flex flex-col">
      {results.map((result, index) =>
        result.tier === 1 ? (
          <li key={result.cafe.id} className="mb-2">
            <ResultCard result={result} wishes={wishes} places={places} />
          </li>
        ) : (
          // A row draws the rule below itself; the first needs one above.
          <li
            key={result.cafe.id}
            className={
              index === firstRow ? "border-t border-foreground" : undefined
            }
          >
            <ResultRow result={result} wishes={wishes} places={places} />
          </li>
        ),
      )}
    </ol>
  );
}
