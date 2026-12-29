// Pure functions over a `Dataset`. Safe to import from client code. Nothing
// here changes its input.
import type { AttributeValue, Dataset, Mention, SourceDocument } from "./types";

/** One attribute of one mention, joined to its cafe, document and creator. */
export interface EvidenceRow {
  mention_id: number;
  cafe_id: number | null;
  /** Null when the mention is unmatched or its cafe is not in the dataset. */
  cafe_name: string | null;
  attribute: string;
  value: AttributeValue;
  /** The attribute's own evidence, else the mention's. */
  quote: string | null;
  document_id: number;
  /** Document fields are null when the document is not in the dataset. */
  document_url: string | null;
  document_title: string | null;
  source_type: string | null;
  published_at: string | null;
  creator_name: string | null;
  account_handle: string | null;
  sentiment: string | null;
}

export type MatchStatus = "matched" | "matched_needs_review" | "unmatched";

function isBlank(text: string | null | undefined): boolean {
  return text == null || text.trim() === "";
}

/** Documents by id. */
export function documentById(dataset: Dataset): Map<number, SourceDocument> {
  return new Map(dataset.documents.map((doc) => [doc.id, doc]));
}

/** Matched mentions grouped by `cafe_id`, in dataset order. */
export function mentionsByCafe<M extends Pick<Mention, "cafe_id">>(dataset: {
  mentions: readonly M[];
}): Map<number, M[]> {
  const byCafe = new Map<number, M[]>();
  for (const mention of dataset.mentions) {
    if (mention.cafe_id === null) continue;
    const list = byCafe.get(mention.cafe_id);
    if (list) list.push(mention);
    else byCafe.set(mention.cafe_id, [mention]);
  }
  return byCafe;
}

/**
 * One row per mention per attribute key. A mention whose cafe or document is
 * missing from the dataset still gets its rows, with those fields null.
 */
export function evidenceRows(dataset: Dataset): EvidenceRow[] {
  const cafeNames = new Map(dataset.cafes.map((cafe) => [cafe.id, cafe.name]));
  const creatorNames = new Map(
    dataset.creators.map((creator) => [creator.id, creator.name]),
  );
  const documents = documentById(dataset);

  const rows: EvidenceRow[] = [];
  for (const mention of dataset.mentions) {
    const doc = documents.get(mention.document_id);
    const cafeName =
      mention.cafe_id === null
        ? null
        : (cafeNames.get(mention.cafe_id) ?? null);
    const creatorName =
      doc?.creator_id == null
        ? null
        : (creatorNames.get(doc.creator_id) ?? null);
    for (const [attribute, entry] of Object.entries(mention.attributes)) {
      rows.push({
        mention_id: mention.id,
        cafe_id: mention.cafe_id,
        cafe_name: cafeName,
        attribute,
        value: entry.value,
        quote: isBlank(entry.evidence) ? mention.evidence : entry.evidence,
        document_id: mention.document_id,
        document_url: doc?.url ?? null,
        document_title: doc?.title ?? null,
        source_type: doc?.source_type ?? null,
        published_at: doc?.published_at ?? null,
        creator_name: creatorName,
        account_handle: doc?.account_handle ?? null,
        sentiment: mention.sentiment,
      });
    }
  }
  return rows;
}

/** Only a null `cafe_id` means unmatched; the score does not decide. */
export function matchStatus(mention: Mention): MatchStatus {
  if (mention.cafe_id === null) return "unmatched";
  return mention.needs_review ? "matched_needs_review" : "matched";
}

/** An attribute value as text: booleans as yes/no, arrays as a comma list. */
export function formatValue(value: AttributeValue): string {
  if (Array.isArray(value)) return value.map(formatValue).join(", ");
  if (typeof value === "boolean") return value ? "yes" : "no";
  return String(value);
}
