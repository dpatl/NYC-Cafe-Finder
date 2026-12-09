// A cafe's evidence regrouped by source document, then by distinct quote, for
// the "by source" view of the cafe detail page; plus the URL parser for the
// evidence view choice. Added by task 157. Pure and safe to import from client
// code. Nothing here changes its input.
//
// Rules:
// - One card per distinct `document_id`; several mentions of one document
//   merge into one card. Card fields come from the first row of the document.
// - Card order: `published_at` newest first (compared as instants), undated
//   cards last, ties by `document_id` ascending.
// - Within a card, quotes are grouped by their text after trimming and
//   collapsing runs of whitespace to one space; otherwise the comparison is
//   exact (case, punctuation, apostrophes and accents count). Blank or null
//   quotes form one `quote: null` group. Groups keep first-seen order;
//   `supports` keeps input row order. Every input row is in exactly one
//   `supports` entry.
// - `author` is `creator_name` when not blank, else `account_handle`, else
//   null. `sentiments` lists distinct non-blank values in first-seen order.
// - `parseEvidenceView`: exactly "source" (the first element of an array)
//   gives "source"; anything else gives "attribute".
import type { EvidenceRow } from "../data/derive";
import type { AttributeValue } from "../data/types";

export interface QuoteGroup {
  /** Null means no quote was recorded. */
  quote: string | null;
  /** Distinct non-blank sentiments, in first-seen order. */
  sentiments: string[];
  supports: { mention_id: number; attribute: string; value: AttributeValue }[];
}

export interface SourceCard {
  document_id: number;
  document_title: string | null;
  document_url: string | null;
  source_type: string | null;
  /** `creator_name`, else `account_handle`, null when both are blank. */
  author: string | null;
  published_at: string | null;
  quotes: QuoteGroup[];
}

export type EvidenceView = "attribute" | "source";

function nonBlank(text: string | null): string | null {
  return text === null || text.trim() === "" ? null : text;
}

function normaliseQuote(quote: string | null): string | null {
  const text = nonBlank(quote);
  return text === null ? null : text.trim().replace(/\s+/g, " ");
}

function instant(publishedAt: string | null): number | null {
  if (publishedAt === null) return null;
  const time = Date.parse(publishedAt);
  return Number.isNaN(time) ? null : time;
}

function compareCards(a: SourceCard, b: SourceCard): number {
  const ta = instant(a.published_at);
  const tb = instant(b.published_at);
  if (ta !== tb) {
    if (ta === null) return 1;
    if (tb === null) return -1;
    return tb - ta;
  }
  return a.document_id - b.document_id;
}

/** The rows regrouped into one card per document, in the order above. */
export function evidenceBySource(rows: readonly EvidenceRow[]): SourceCard[] {
  const cards = new Map<number, SourceCard>();
  const groupsByCard = new Map<number, Map<string | null, QuoteGroup>>();

  for (const row of rows) {
    let card = cards.get(row.document_id);
    let groups = groupsByCard.get(row.document_id);
    if (card === undefined || groups === undefined) {
      card = {
        document_id: row.document_id,
        document_title: row.document_title,
        document_url: row.document_url,
        source_type: row.source_type,
        author: nonBlank(row.creator_name) ?? nonBlank(row.account_handle),
        published_at: row.published_at,
        quotes: [],
      };
      groups = new Map();
      cards.set(row.document_id, card);
      groupsByCard.set(row.document_id, groups);
    }

    const quote = normaliseQuote(row.quote);
    let group = groups.get(quote);
    if (group === undefined) {
      group = { quote, sentiments: [], supports: [] };
      groups.set(quote, group);
      card.quotes.push(group);
    }

    const sentiment = nonBlank(row.sentiment);
    if (sentiment !== null && !group.sentiments.includes(sentiment)) {
      group.sentiments.push(sentiment);
    }
    group.supports.push({
      mention_id: row.mention_id,
      attribute: row.attribute,
      value: row.value,
    });
  }

  return [...cards.values()].sort(compareCards);
}

/** The evidence view a URL value asks for; anything unknown is "attribute". */
export function parseEvidenceView(
  value: string | string[] | undefined,
): EvidenceView {
  const first = Array.isArray(value) ? value[0] : value;
  return first === "source" ? "source" : "attribute";
}
