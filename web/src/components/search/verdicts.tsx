// Task 282: what a result says about each wish, in words. Verdicts only: no
// quotes, sources or counts. Shared by the result card and the result row.

import { Badge } from "@/components/ui/badge";
import type { Wish } from "@/lib/search/parse";
import type { SearchResult, Verdict } from "@/lib/search/search";

type Verdicts = SearchResult["verdicts"];

interface Wording {
  /** Completes "No info on" and "Reports vary on". */
  subject: string;
  yes: string;
  partly: string;
  no: string;
}

const WORDING: Readonly<Record<Wish, Wording>> = {
  quiet: {
    subject: "noise",
    yes: "Quiet",
    partly: "Moderate noise",
    no: "Loud",
  },
  outlets: {
    subject: "outlets",
    yes: "Outlets",
    partly: "Few outlets",
    no: "No outlets",
  },
  wifi: {
    subject: "Wi-Fi",
    yes: "Wi-Fi",
    partly: "Limited Wi-Fi",
    no: "No Wi-Fi",
  },
  laptop: {
    subject: "laptops",
    yes: "Laptop friendly",
    partly: "Laptops limited",
    no: "No laptops",
  },
  seating: {
    subject: "seating",
    yes: "Plenty of seats",
    partly: "Limited seating",
    no: "Very few seats",
  },
};

const LOOK = { yes: "success", partly: "outline", no: "secondary" } as const;

/** The asked-for wishes in the order asked, then the other known ones. */
export function wishesToShow(verdicts: Verdicts, asked: Wish[]): Wish[] {
  const others = (Object.keys(WORDING) as Wish[]).filter(
    (wish) => !asked.includes(wish) && verdicts[wish].verdict !== "unknown",
  );
  return [...asked, ...others];
}

/** "No info on noise, outlets or Wi-Fi". */
export function noInfoOn(wishes: Wish[]): string {
  const subjects = wishes.map((wish) => WORDING[wish].subject);
  const last = subjects.pop();
  const before = subjects.length > 0 ? `${subjects.join(", ")} or ` : "";
  return `No info on ${before}${last}`;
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
