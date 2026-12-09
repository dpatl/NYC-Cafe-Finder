import Link from "next/link";
import { CafeTable } from "@/components/cafes/cafe-table";
import { Missing, SourceLink } from "@/components/cafes/EvidenceList";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { MentionRow } from "@/lib/breakdown/dimensions";
import type { CafeListRow } from "@/lib/cafes/query";
import { matchStatus } from "@/lib/data/derive";
import { ROWS_ANCHOR } from "./explore-url";

// Readings chosen where the spec left room:
// - Cafe rows are in the cafe list's default order (most mentions first, then
//   name); mention rows are in the dataset's order, as `rowsBehind` gives them.
// - A fact a mention lacks is said in words (DESIGN.md): "not recorded" for a
//   null score, "no sentiment", "no quote", "source not in the data".
// - The score is shown as stored ("47.06 / 100"), never rounded or rescaled.
// - The quote is the mention's own evidence. Behind an attribute bar it is
//   that attribute's quote when it has one, since that is what the bar counts.

function isBlank(text: string | null | undefined): text is null | undefined {
  return text == null || text.trim() === "";
}

/** The quote to show for a mention; null when it has none at all. */
function quoteOf(row: MentionRow, attribute: string | null): string | null {
  const { attributes, evidence } = row.mention;
  if (attribute !== null && Object.hasOwn(attributes, attribute)) {
    const own = attributes[attribute]?.evidence;
    if (!isBlank(own)) return own;
  }
  if (!isBlank(evidence)) return evidence;
  for (const entry of Object.values(attributes)) {
    if (!isBlank(entry.evidence)) return entry.evidence;
  }
  return null;
}

function MentionTable({
  rows,
  attribute,
}: {
  rows: readonly MentionRow[];
  attribute: string | null;
}) {
  return (
    <div className="rounded-lg border-2 border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Raw name</TableHead>
            <TableHead>Matched cafe</TableHead>
            <TableHead>Source</TableHead>
            <TableHead>Sentiment</TableHead>
            <TableHead>Match status</TableHead>
            <TableHead className="text-right">Score</TableHead>
            <TableHead>Quote</TableHead>
            <TableHead>Source link</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const { mention, document, cafe } = row;
            const quote = quoteOf(row, attribute);
            return (
              <TableRow key={mention.id}>
                <TableCell className="font-bold">
                  {isBlank(mention.raw_name) ? (
                    <Missing>no name</Missing>
                  ) : (
                    mention.raw_name
                  )}
                </TableCell>
                <TableCell>
                  {mention.cafe_id === null ? (
                    <Missing>unmatched</Missing>
                  ) : cafe === null ? (
                    <Missing>{`cafe #${mention.cafe_id}, not in the data`}</Missing>
                  ) : (
                    <Link
                      href={`/cafes/${cafe.id}`}
                      className="rounded-sm underline underline-offset-4 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {cafe.name}
                    </Link>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {document === null ? (
                    <Missing>source not in the data</Missing>
                  ) : (
                    document.source_type
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {mention.sentiment === null ? (
                    <Missing>no sentiment</Missing>
                  ) : (
                    mention.sentiment
                  )}
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className="font-mono">
                    {matchStatus(mention)}
                  </Badge>
                </TableCell>
                <TableCell className="text-right font-mono whitespace-nowrap">
                  {mention.match_score === null ? (
                    <Missing>not recorded</Missing>
                  ) : (
                    `${mention.match_score} / 100`
                  )}
                </TableCell>
                <TableCell className="max-w-md">
                  {quote === null ? (
                    <Missing>no quote</Missing>
                  ) : (
                    <q>{quote}</q>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <SourceLink url={document?.url ?? null} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function PageLink({
  href,
  children,
}: {
  href: string | null;
  children: string;
}) {
  if (href === null) {
    return (
      <Button variant="outline" size="sm" disabled>
        {children}
      </Button>
    );
  }
  return (
    <Button variant="outline" size="sm" asChild>
      <Link href={href}>{children}</Link>
    </Button>
  );
}

export type BucketPage =
  | { rowSet: "cafes"; rows: readonly CafeListRow[] }
  | {
      rowSet: "mentions";
      rows: readonly MentionRow[];
      /** The attribute the chosen bar stands for, when grouped by attribute. */
      attribute: string | null;
    };

interface BucketRowsProps {
  /** The chosen bar's value, shown as stored. */
  value: string;
  /** Rows behind the bar, across all pages. */
  total: number;
  /** The page shown, 1-based and already clamped. */
  page: number;
  pageCount: number;
  /** 0-based position of the first row shown. */
  start: number;
  /** One page of rows. */
  shown: BucketPage;
  /** The address of a page of these rows. */
  pageHref: (page: number) => string;
}

/** The rows behind the chosen bar: a heading, one page of rows, and paging. */
export function BucketRows({
  value,
  total,
  page,
  pageCount,
  start,
  shown,
  pageHref,
}: BucketRowsProps) {
  const anchored = (target: number) => `${pageHref(target)}#${ROWS_ANCHOR}`;
  return (
    <section id={ROWS_ANCHOR} className="flex scroll-mt-4 flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-xl font-extrabold tracking-tight whitespace-pre-wrap">
          {`${value}: ${total} ${total === 1 ? "row" : "rows"}`}
        </h2>
        {pageCount > 1 ? (
          <p className="text-sm text-muted-foreground">
            {`showing ${start + 1} to ${start + shown.rows.length}`}
          </p>
        ) : null}
      </div>
      {shown.rowSet === "cafes" ? (
        <CafeTable rows={shown.rows} />
      ) : (
        <MentionTable rows={shown.rows} attribute={shown.attribute} />
      )}
      {pageCount > 1 ? (
        <nav aria-label="Pages of rows" className="flex items-center gap-4">
          <PageLink href={page > 1 ? anchored(page - 1) : null}>
            Previous
          </PageLink>
          <span className="text-sm font-bold">
            Page {page} of {pageCount}
          </span>
          <PageLink href={page < pageCount ? anchored(page + 1) : null}>
            Next
          </PageLink>
        </nav>
      ) : null}
    </section>
  );
}
