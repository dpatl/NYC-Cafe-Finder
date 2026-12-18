import Link from "next/link";
import { Missing, SourceLink } from "@/components/cafes/EvidenceList";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { UnmatchedFacets, UnmatchedRow } from "@/lib/conflicts/unmatched";
import {
  UNMATCHED_ANCHOR,
  conflictsHref,
  type ConflictsListParams,
} from "./conflicts-url";
import { RuleName } from "./rule-name";
import { UnmatchedFilters, type UnmatchedChoice } from "./unmatched-filters";
import { mentionName, plural, reasonText } from "./wording";

// Moved to `src/lib/conflicts/unmatched.ts` (task 163); re-exported here.
export type { UnmatchedRow };

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    // min-w-0 / shrink-0 let a long value (the plain rule label, task 195)
    // wrap inside the row at phone width instead of pushing the page sideways.
    <div className="flex min-w-0 gap-2">
      <dt className="shrink-0 text-muted-foreground">{label} </dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function Item({ row }: { row: UnmatchedRow }) {
  const { doubt, mention, document } = row;
  const candidates = mention.match_candidates ?? [];
  return (
    <li
      data-testid="unmatched-mention"
      className="flex flex-col gap-2 py-4 text-sm first:pt-0 last:pb-0"
    >
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-base font-extrabold">{mentionName(mention)}</span>{" "}
        <span className="font-mono text-muted-foreground">
          mention #{mention.id}
        </span>
      </p>
      <dl className="flex flex-wrap gap-x-8 gap-y-1">
        <Field label="Match score">
          {mention.match_score === null ? (
            <Missing>not recorded</Missing>
          ) : (
            <span className="font-mono font-bold">{`${mention.match_score} / 100`}</span>
          )}
        </Field>{" "}
        <Field label="Rule">
          <RuleName rule={mention.match_reasons.rule} />
        </Field>{" "}
        <Field label="Why in doubt">
          {doubt.reasons
            .map((reason) => reasonText(reason, mention))
            .join("; ")}
        </Field>
      </dl>
      <p>
        <span className="text-muted-foreground">Candidates </span>
        {candidates.length === 0 ? (
          <Missing>none recorded</Missing>
        ) : (
          candidates
            .map((candidate) =>
              typeof candidate.name_score === "number"
                ? `${candidate.name} (name score ${candidate.name_score})`
                : `${candidate.name} (no name score)`,
            )
            .join(", ")
        )}
      </p>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {document === undefined ? (
          <Missing>source not in the data</Missing>
        ) : (
          <span className="font-bold">{document.source_type}</span>
        )}{" "}
        <SourceLink url={document?.url ?? null} />
      </p>
    </li>
  );
}

function PageLink({
  page,
  list,
  enabled,
  children,
}: {
  page: number;
  list: ConflictsListParams;
  enabled: boolean;
  children: string;
}) {
  if (!enabled) {
    return (
      <Button variant="outline" size="sm" disabled>
        {children}
      </Button>
    );
  }
  // The link lands on the list, not on the top of the tab above it.
  return (
    <Button variant="outline" size="sm" asChild>
      <Link
        href={`${conflictsHref("identity_doubt", page, list)}#${UNMATCHED_ANCHOR}`}
      >
        {children}
      </Link>
    </Button>
  );
}

/** The count line: plain with no filter, "N of M ... match these filters" with one. */
function countText({
  total,
  unfilteredTotal,
  filtered,
  start,
  shown,
  pageCount,
}: {
  total: number;
  unfilteredTotal: number;
  filtered: boolean;
  start: number;
  shown: number;
  pageCount: number;
}): string {
  if (unfilteredTotal === 0) {
    return "No mention is left without a cafe and in doubt.";
  }
  if (total === 0) return "No mention matches these filters.";
  const showing =
    pageCount > 1
      ? `, showing ${(start + 1).toLocaleString("en-US")} to ${(start + shown).toLocaleString("en-US")}`
      : "";
  const what = filtered
    ? `${total.toLocaleString("en-US")} of ${plural(unfilteredTotal, "mention", "mentions")} matched to no cafe match these filters`
    : `${plural(total, "mention", "mentions")} matched to no cafe`;
  return what + showing;
}

/**
 * The second list of the identity-doubt tab: mentions matched to no cafe that
 * have a doubt reason, filtered, sorted and one page of them. `total` is the
 * length of the filtered list, `unfilteredTotal` that of the whole list,
 * `start` the 0-based position of the first row shown. `choice` holds only
 * values taken from the URL and found in `facets`, so the paging links write
 * nothing that does not parse back.
 */
export function UnmatchedMentions({
  rows,
  total,
  unfilteredTotal,
  start,
  page,
  pageCount,
  facets,
  choice,
}: {
  rows: readonly UnmatchedRow[];
  total: number;
  unfilteredTotal: number;
  start: number;
  page: number;
  pageCount: number;
  facets: UnmatchedFacets;
  choice: UnmatchedChoice;
}) {
  // Sorting alone is not a filter: the count line stays plain.
  const filtered =
    choice.rule !== null || choice.source !== null || choice.hideNoCandidates;
  return (
    <section id={UNMATCHED_ANCHOR} className="flex scroll-mt-4 flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-xl font-extrabold tracking-tight">
          Unmatched mentions
        </h2>
        <p className="text-sm text-muted-foreground">
          {countText({
            total,
            unfilteredTotal,
            filtered,
            start,
            shown: rows.length,
            pageCount,
          })}
        </p>
      </div>
      {unfilteredTotal === 0 ? null : (
        <UnmatchedFilters facets={facets} choice={choice} />
      )}
      {unfilteredTotal > 0 && total === 0 ? (
        <p className="text-sm">
          <a
            href={`${conflictsHref("identity_doubt")}#${UNMATCHED_ANCHOR}`}
            className="rounded-sm font-bold underline underline-offset-4 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            Clear filters
          </a>
        </p>
      ) : null}
      {rows.length === 0 ? null : (
        <Card>
          <CardContent>
            <ul className="flex flex-col divide-y divide-border/20">
              {rows.map((row) => (
                <Item key={row.mention.id} row={row} />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      {pageCount <= 1 ? null : (
        <nav
          aria-label="Pages of unmatched mentions"
          className="flex items-center gap-4"
        >
          <PageLink page={page - 1} list={choice} enabled={page > 1}>
            Previous
          </PageLink>
          <span className="text-sm font-bold">
            Page {page} of {pageCount}
          </span>
          <PageLink page={page + 1} list={choice} enabled={page < pageCount}>
            Next
          </PageLink>
        </nav>
      )}
    </section>
  );
}
