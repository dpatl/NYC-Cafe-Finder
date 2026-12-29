// Task 282: the plain ruled row for a cafe we know little about (tiers 2 and
// 3).

import type { Wish } from "@/lib/search/parse";
import type { Place } from "@/lib/search/places";
import type { SearchResult } from "@/lib/search/search";
import { cn } from "@/lib/utils";
import { CafeNameLink, CafePlace } from "./cafe-name-link";
import { VerdictList, WHOLE_LINK } from "./verdicts";

interface ResultRowProps {
  result: SearchResult;
  wishes: Wish[];
  places: Place[];
}

export function ResultRow({ result, wishes, places }: ResultRowProps) {
  const { cafe, verdicts } = result;

  return (
    <div
      className={cn(
        WHOLE_LINK,
        "flex flex-col justify-center gap-1 border-b border-border px-3 py-2",
      )}
    >
      <div className="flex flex-wrap items-baseline gap-x-4">
        <div className="max-w-full font-semibold">
          <CafeNameLink cafe={cafe} />
        </div>{" "}
        <CafePlace cafe={cafe} places={places} />
      </div>{" "}
      <VerdictList verdicts={verdicts} wishes={wishes} />
    </div>
  );
}
