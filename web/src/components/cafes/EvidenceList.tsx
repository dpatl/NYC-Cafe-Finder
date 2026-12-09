import { ExternalLink } from "lucide-react";
import { attributeLabel, safeSourceUrl } from "@/lib/cafes/detail";
import { formatValue, type EvidenceRow } from "@/lib/data/derive";

/** A fact the source did not give: quiet, and worded so it reads as meant. */
export function Missing({ children }: { children: string }) {
  return <span className="text-muted-foreground">{children}</span>;
}

const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** The published date as "15 Jun 2026" (UTC), or a note when there is none. */
export function PublishedDate({ value }: { value: string | null }) {
  const time = value === null ? Number.NaN : Date.parse(value);
  if (value === null || Number.isNaN(time)) return <Missing>no date</Missing>;
  return <time dateTime={value}>{DATE_FORMAT.format(time)}</time>;
}

function isBlank(text: string | null): text is null {
  return text === null || text.trim() === "";
}

/**
 * A link to a source document, in a new tab. Only an http(s) address becomes
 * a link; anything else is said in words.
 */
export function SourceLink({ url: stored }: { url: string | null }) {
  const url = safeSourceUrl(stored);
  if (url === null) return <Missing>no usable source link</Missing>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 rounded-sm font-bold underline underline-offset-4 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      Open source <ExternalLink aria-hidden="true" className="size-3.5" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

// The `{" "}` between the parts keep them apart as text (copying, screen
// readers); the flex gaps do the visual spacing.
function EvidenceItem({ row }: { row: EvidenceRow }) {
  const author = isBlank(row.creator_name)
    ? row.account_handle
    : row.creator_name;
  return (
    <li className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="font-extrabold">{attributeLabel(row.attribute)}</span>{" "}
        <span className="rounded-sm border-2 border-border bg-background px-2 py-0.5 font-mono text-xs font-bold">
          {formatValue(row.value)}
        </span>{" "}
      </p>
      {isBlank(row.quote) ? (
        <p className="text-sm">
          <Missing>no quote recorded</Missing>
        </p>
      ) : (
        <blockquote className="border-l-4 border-border/40 pl-3 text-base">
          {row.quote}
        </blockquote>
      )}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        {isBlank(row.source_type) ? (
          <Missing>source not in the data</Missing>
        ) : (
          <span className="font-bold">{row.source_type}</span>
        )}{" "}
        {isBlank(author) ? (
          <Missing>no creator or account</Missing>
        ) : (
          <span>{author}</span>
        )}{" "}
        <PublishedDate value={row.published_at} />{" "}
        {isBlank(row.sentiment) ? (
          <Missing>no sentiment</Missing>
        ) : (
          <span>{row.sentiment}</span>
        )}{" "}
        <SourceLink url={row.document_url} />
      </p>
    </li>
  );
}

/**
 * The quotes behind a mark or an attribute: one item per evidence row, with
 * the attribute, its value, the quote, where it came from and a link to the
 * source. Only an http(s) address becomes a link. Renders nothing for no rows.
 */
export function EvidenceList({ rows }: { rows: readonly EvidenceRow[] }) {
  if (rows.length === 0) return null;
  return (
    <ul className="flex flex-col divide-y divide-border/20">
      {rows.map((row) => (
        <EvidenceItem key={`${row.mention_id}:${row.attribute}`} row={row} />
      ))}
    </ul>
  );
}
