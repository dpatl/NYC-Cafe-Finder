import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { PublishedDate } from "@/components/cafes/EvidenceList";
import { Card, CardContent } from "@/components/ui/card";
import { attributeLabel } from "@/lib/cafes/detail";
import type { CafeConflicts, ConflictKind } from "@/lib/conflicts";
import type { Cafe } from "@/lib/data/types";
import { pendingReviewsText, plural } from "./wording";

function Value({ children }: { children: string }) {
  return <span className="font-mono font-bold">{children}</span>;
}

/** Items in a row, separated as text too ("a; b"). */
function joined(parts: ReactNode[], separator: string): ReactNode {
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index === 0 ? null : separator}
      {part}
    </Fragment>
  ));
}

/** "Outlets: few / none" for each attribute in dispute. */
function disagreementSummary(conflicts: CafeConflicts): ReactNode {
  return joined(
    conflicts.disagreements.map((found) => (
      <span key={found.attribute}>
        {attributeLabel(found.attribute)}:{" "}
        {joined(
          found.values.map((value) => <Value key={value}>{value}</Value>),
          " / ",
        )}
      </span>
    )),
    "; ",
  );
}

/** "Outlets: none (22 Aug 2025) is newer than few (27 Jun 2025)". */
function newerOlderSummary(conflicts: CafeConflicts): ReactNode {
  return joined(
    conflicts.newerOlder.map((dated) => (
      <span key={dated.attribute}>
        {attributeLabel(dated.attribute)}: <Value>{dated.newer.value}</Value> (
        <PublishedDate value={dated.newer.date} />) is newer than{" "}
        {joined(
          dated.older.map((older) => (
            <span key={older.value}>
              <Value>{older.value}</Value> (
              <PublishedDate value={older.date} />)
            </span>
          )),
          ", ",
        )}
      </span>
    )),
    "; ",
  );
}

/** How many mentions and reviews raise each reason, in plain words. */
function identitySummary(conflicts: CafeConflicts): string {
  const { mentions, reviews } = conflicts.identity;
  const having = (reason: string) =>
    mentions.filter((doubt) => doubt.reasons.some((each) => each === reason))
      .length;
  const low = having("low_score");
  const close = having("close_candidates");
  const disagree = having("sources_disagree");
  const parts: string[] = [];
  if (low > 0) {
    parts.push(
      `${plural(low, "mention", "mentions")} with a low or missing match score`,
    );
  }
  if (close > 0) {
    parts.push(`${plural(close, "mention", "mentions")} with close candidates`);
  }
  if (disagree > 0) {
    parts.push(
      `${plural(disagree, "mention", "mentions")} where sources disagree on the place`,
    );
  }
  if (reviews.length > 0) parts.push(pendingReviewsText(reviews.length));
  return parts.join("; ");
}

function summaryOf(kind: ConflictKind, conflicts: CafeConflicts): ReactNode {
  if (kind === "attribute_disagreement") return disagreementSummary(conflicts);
  if (kind === "newer_contradicts_older") return newerOlderSummary(conflicts);
  return identitySummary(conflicts);
}

/**
 * The cafes that have one kind of conflict, each linking to its detail page
 * with a one-line summary. `entries` are in ascending cafe id order, as
 * `computeConflicts` gives them.
 *
 * Reading chosen for task 109: `computeConflicts` also reports a cafe id that
 * mentions or reviews point at when the cafe row itself is not in the loaded
 * data (snapshots are partial). Such a cafe is counted on the tab AND listed
 * here, by id and without a link (it has no detail page), so a tab's count
 * always equals the length of its list.
 */
export function ConflictCafeList({
  kind,
  entries,
  cafes,
}: {
  kind: ConflictKind;
  entries: readonly CafeConflicts[];
  cafes: ReadonlyMap<number, Cafe>;
}) {
  if (entries.length === 0) {
    return (
      <Card className="max-w-3xl">
        <CardContent>
          <p className="text-sm text-muted-foreground">
            No cafe has this kind of conflict.
          </p>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardContent>
        <ul className="flex flex-col divide-y divide-border/20">
          {entries.map((conflicts) => {
            const cafe = cafes.get(conflicts.cafe_id);
            return (
              <li
                key={conflicts.cafe_id}
                className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3 text-sm first:pt-0 last:pb-0"
              >
                {cafe === undefined ? (
                  <span>
                    <span className="font-mono font-bold">
                      Cafe #{conflicts.cafe_id}
                    </span>{" "}
                    <span className="text-muted-foreground">
                      not in the loaded data, so it has no page
                    </span>
                  </span>
                ) : (
                  <Link
                    href={`/cafes/${cafe.id}`}
                    className="rounded-sm font-bold underline underline-offset-4 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {cafe.name}
                  </Link>
                )}{" "}
                <span>{summaryOf(kind, conflicts)}</span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
