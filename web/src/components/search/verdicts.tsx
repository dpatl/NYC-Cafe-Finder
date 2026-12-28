// Task 282: what a result says about each wish, in words. Verdicts only: no
// quotes, sources or counts. Shared by the result card and the result row.

import { Badge } from "@/components/ui/badge";
import type { Wish } from "@/lib/search/parse";
import type { SearchResult, Verdict } from "@/lib/search/search";
import { noInfoOn, WORDING } from "@/lib/search/wording";

type Verdicts = SearchResult["verdicts"];

/** The badge of each verdict; the cafe page (task 311) uses the same tones. */
export const LOOK = {
  yes: "success",
  partly: "outline",
  no: "secondary",
} as const;

/** The asked-for wishes in the order asked, then the other known ones. */
export function wishesToShow(verdicts: Verdicts, asked: Wish[]): Wish[] {
  const others = (Object.keys(WORDING) as Wish[]).filter(
    (wish) => !asked.includes(wish) && verdicts[wish].verdict !== "unknown",
  );
  return [...asked, ...others];
}

function VerdictMark({ wish, verdict }: { wish: Wish; verdict: Verdict }) {
  if (verdict.verdict === "unknown") {
    return (
      <span className="text-sm text-muted-foreground">{noInfoOn([wish])}</span>
    );
  }
  return (
    <Badge variant={verdict.varies ? "outline" : LOOK[verdict.verdict]}>
      {verdict.varies
        ? `Reports vary on ${WORDING[wish].subject}`
        : WORDING[wish][verdict.verdict]}
    </Badge>
  );
}

export function VerdictList({
  verdicts,
  wishes,
}: {
  verdicts: Verdicts;
  wishes: Wish[];
}) {
  if (wishes.length === 0) return null;
  return (
    <ul className="flex flex-wrap items-center gap-2">
      {wishes.map((wish) => (
        <li key={wish}>
          <VerdictMark wish={wish} verdict={verdicts[wish]} />{" "}
        </li>
      ))}
    </ul>
  );
}
