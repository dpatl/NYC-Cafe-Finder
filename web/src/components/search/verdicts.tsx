// Task 282: what a result says about each wish, in words. Verdicts only: no
// quotes, sources or counts. Shared by the result card and the result row.

import type { ReactNode } from "react";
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

/**
 * On the card or row around a result's one link: it is what the link's click
 * area covers, so it changes on hover and takes the keyboard focus ring.
 */
export const WHOLE_LINK =
  "relative min-h-11 hover:bg-accent has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring";

/** The asked-for wishes in the order asked, then the other known ones. */
export function wishesToShow(verdicts: Verdicts, asked: Wish[]): Wish[] {
  const others = (Object.keys(WORDING) as Wish[]).filter(
    (wish) => !asked.includes(wish) && verdicts[wish].verdict !== "unknown",
  );
  return [...asked, ...others];
}

function VerdictMark({ wish, verdict }: { wish: Wish; verdict: Verdict }) {
  // Unknown wishes are not marks: they share one line.
  if (verdict.verdict === "unknown") return null;
  return (
    <Badge variant={verdict.varies ? "outline" : LOOK[verdict.verdict]}>
      {verdict.varies
        ? `Reports vary on ${WORDING[wish].subject}`
        : WORDING[wish][verdict.verdict]}
    </Badge>
  );
}

/**
 * The known verdicts as badges, the asked ones first, after `lead`; then one
 * line for all the asked wishes that are unknown.
 */
export function VerdictList({
  verdicts,
  wishes,
  lead,
}: {
  verdicts: Verdicts;
  wishes: Wish[];
  lead?: ReactNode;
}) {
  const isUnknown = (wish: Wish) => verdicts[wish].verdict === "unknown";
  const known = wishesToShow(verdicts, wishes).filter(
    (wish) => !isUnknown(wish),
  );
  const unknown = wishes.filter(isUnknown);

  return (
    <>
      {(lead || known.length > 0) && (
        <ul className="flex flex-wrap items-center gap-1">
          {lead && <li>{lead} </li>}
          {known.map((wish) => (
            <li key={wish}>
              <VerdictMark wish={wish} verdict={verdicts[wish]} />{" "}
            </li>
          ))}
        </ul>
      )}{" "}
      {unknown.length > 0 && (
        <p className="text-sm text-muted-foreground">{noInfoOn(unknown)}</p>
      )}
    </>
  );
}
