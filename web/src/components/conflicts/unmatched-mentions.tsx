import Link from "next/link";
import { Missing, SourceLink } from "@/components/cafes/EvidenceList";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { MentionDoubt } from "@/lib/conflicts";
import type { Mention, SourceDocument } from "@/lib/data/types";
import { UNMATCHED_ANCHOR, conflictsHref } from "./conflicts-url";
import { mentionName, plural, reasonText } from "./wording";

export interface UnmatchedRow {
  doubt: MentionDoubt;
  mention: Mention;
  /** Undefined when the mention's document is not in the loaded data. */
  document: SourceDocument | undefined;
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-2">
      <dt className="text-muted-foreground">{label} </dt>
      <dd>{children}</dd>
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
          <span className="font-mono font-bold">
            {mention.match_reasons.rule}
          </span>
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
  enabled,
  children,
}: {
  page: number;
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
        href={`${conflictsHref("identity_doubt", page)}#${UNMATCHED_ANCHOR}`}
      >
        {children}
      </Link>
    </Button>
  );
}

/**
 * The second list of the identity-doubt tab: mentions matched to no cafe that
 * have a doubt reason, one page of them. `total` is the length of the whole
 * list and `start` the 0-based position of the first row shown.
 */
export function UnmatchedMentions({
  rows,
  total,
  start,
  page,
  pageCount,
}: {
  rows: readonly UnmatchedRow[];
  total: number;
  start: number;
  page: number;
  pageCount: number;
}) {
  return (
    <section id={UNMATCHED_ANCHOR} className="flex scroll-mt-4 flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-xl font-extrabold tracking-tight">
          Unmatched mentions
        </h2>
        <p className="text-sm text-muted-foreground">
          {total === 0
            ? "No mention is left without a cafe and in doubt."
            : `${plural(total, "mention", "mentions")} matched to no cafe` +
              (pageCount > 1
                ? `, showing ${(start + 1).toLocaleString("en-US")} to ${(start + rows.length).toLocaleString("en-US")}`
                : "")}
        </p>
      </div>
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
          <PageLink page={page - 1} enabled={page > 1}>
            Previous
          </PageLink>
          <span className="text-sm font-bold">
            Page {page} of {pageCount}
          </span>
          <PageLink page={page + 1} enabled={page < pageCount}>
            Next
          </PageLink>
        </nav>
      )}
    </section>
  );
}
