import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { QuoteGroup, SourceCard } from "@/lib/cafes/by-source";
import { attributeLabel } from "@/lib/cafes/detail";
import { formatValue } from "@/lib/data/derive";
import { Missing, PublishedDate, SourceLink } from "./EvidenceList";

function isBlank(text: string | null): text is null {
  return text === null || text.trim() === "";
}

/** One distinct quote of a source, then every attribute value it supports. */
function QuoteItem({ group }: { group: QuoteGroup }) {
  return (
    <li
      data-testid="quote-group"
      className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0"
    >
      {group.quote === null ? (
        <p className="text-sm">
          <Missing>no quote recorded</Missing>
        </p>
      ) : (
        <blockquote className="border-l-4 border-border/40 pl-3 text-base">
          {group.quote}
        </blockquote>
      )}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {group.supports.map((support) => (
          <li
            key={`${support.mention_id}:${support.attribute}`}
            data-testid="source-support"
            className="flex flex-wrap items-baseline gap-x-2"
          >
            <span className="font-extrabold">
              {attributeLabel(support.attribute)}
            </span>{" "}
            <span className="rounded-sm border-2 border-border bg-background px-2 py-0.5 font-mono text-xs font-bold">
              {formatValue(support.value)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-sm">
        {group.sentiments.length === 0 ? (
          <Missing>no sentiment</Missing>
        ) : (
          <span>{group.sentiments.join(", ")}</span>
        )}
      </p>
    </li>
  );
}

// The `{" "}` between the parts keep them apart as text (copying, screen
// readers); the flex gaps do the visual spacing.
function SourceItem({ card }: { card: SourceCard }) {
  return (
    <li>
      <Card data-testid="source-card">
        <CardHeader className="gap-2">
          <h3 className="text-lg leading-snug font-extrabold break-words">
            {isBlank(card.document_title) ? "Open source" : card.document_title}
          </h3>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {isBlank(card.source_type) ? (
              <Missing>source not in the data</Missing>
            ) : (
              <span className="font-bold">{card.source_type}</span>
            )}{" "}
            {card.author === null ? (
              <Missing>no creator or account</Missing>
            ) : (
              <span>{card.author}</span>
            )}{" "}
            <PublishedDate value={card.published_at} />{" "}
            <SourceLink url={card.document_url} />
          </p>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y divide-border/20">
            {card.quotes.map((group) => (
              <QuoteItem key={group.quote ?? ""} group={group} />
            ))}
          </ul>
        </CardContent>
      </Card>
    </li>
  );
}

/**
 * A cafe's evidence by source document: one card per document with its
 * title, where it came from and one link to it, then each distinct quote once
 * with every attribute value it supports. Renders nothing for no cards.
 */
export function EvidenceBySource({ cards }: { cards: readonly SourceCard[] }) {
  if (cards.length === 0) return null;
  return (
    <ul className="flex flex-col gap-6">
      {cards.map((card) => (
        <SourceItem key={card.document_id} card={card} />
      ))}
    </ul>
  );
}
