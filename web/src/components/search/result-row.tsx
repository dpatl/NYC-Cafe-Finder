// Task 282: the plain ruled row for a cafe we know little about (tiers 2 and
// 3).

import type { Wish } from "@/lib/search/parse";
import type { SearchResult } from "@/lib/search/search";
import { noInfoOn } from "@/lib/search/wording";
import { CafeNameLink, CafePlace } from "./cafe-name-link";
import { VerdictList, wishesToShow } from "./verdicts";

interface ResultRowProps {
  result: SearchResult;
  wishes: Wish[];
}

export function ResultRow({ result, wishes }: ResultRowProps) {
  const { cafe, verdicts } = result;
  const isUnknown = (wish: Wish) => verdicts[wish].verdict === "unknown";
  const known = wishesToShow(verdicts, wishes).filter(
    (wish) => !isUnknown(wish),
  );
  const unknown = wishes.filter(isUnknown);

  return (
    <div className="flex flex-col gap-1 border-b border-border py-2">
      <div className="flex flex-wrap items-center gap-x-4">
        <div className="max-w-full font-semibold">
          <CafeNameLink cafe={cafe} />
        </div>{" "}
        <CafePlace cafe={cafe} />
      </div>{" "}
      <VerdictList verdicts={verdicts} wishes={known} />
      {unknown.length > 0 && (
        <p className="text-sm text-muted-foreground">{noInfoOn(unknown)}</p>
      )}
    </div>
  );
}
