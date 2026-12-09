// The public cafe profile (task 172): one eligible cafe's public fields and
// the attributes that are backed by a quote and a source link. Pure and client
// safe: it only imports types from the public dataset and pure helpers, and
// nothing here changes its input.
//
// - Eligible = `match_exclude` is null; otherwise there is no profile.
// - A quote comes from a confirmed mention (`needs_review` false) of this
//   cafe: the attribute's own evidence, or the mention's evidence when that is
//   blank (as `evidenceRows` does), with a safe document URL.
// - An attribute with no quote is left out: the page never shows an unbacked
//   claim. At most 3 quotes per attribute, newest first, undated last.
// - `WORK_ATTRIBUTES` come first in their order, then other keys sorted.
// - An attribute's `values` are only those behind its (at most 3) shown
//   quotes, not every value its mentions give.
import {
  attributeLabel,
  safeSourceUrl,
  WORK_ATTRIBUTES,
} from "../cafes/detail";
import { formatValue } from "../data/derive";
import type { AttributeValue } from "../data/types";
import type { PublicDataset, PublicDocument } from "./data";

/** Most quotes shown per attribute. */
export const MAX_QUOTES_PER_ATTRIBUTE = 3;

export interface PublicQuote {
  text: string;
  sourceUrl: string;
  sourceType: string | null;
  /** The document's source, e.g. "tiktok" or a blog's name. */
  sourceName: string | null;
  /** The creator's name, when the document has a known creator. */
  creator: string | null;
  publishedAt: string | null;
}

export interface PublicProfileAttribute {
  key: string;
  label: string;
  /** The distinct values (as `formatValue` text) the shown quotes back. */
  values: string[];
  quotes: PublicQuote[];
}

export interface PublicCafeProfile {
  id: number;
  name: string;
  address: string | null;
  borough: string | null;
  category: string | null;
  website: string | null;
  workFriendly: boolean | null;
  attributes: PublicProfileAttribute[];
}

interface Candidate {
  quote: PublicQuote;
  value: AttributeValue;
  time: number;
}

const isBlank = (text: string | null | undefined): boolean =>
  text == null || text.trim() === "";

const timeOf = (iso: string | null): number => {
  if (iso === null) return Number.NEGATIVE_INFINITY;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
};

/** WORK_ATTRIBUTES first in their order, then the rest alphabetically. */
function compareKeys(a: string, b: string): number {
  const ia = WORK_ATTRIBUTES.indexOf(a);
  const ib = WORK_ATTRIBUTES.indexOf(b);
  if (ia !== -1 || ib !== -1) {
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The public profile of cafe `id`, or null when the id is unknown or the cafe
 * is excluded from matching. Scores, conflicts and match details are never
 * part of it.
 */
export function publicCafeProfile(
  data: PublicDataset,
  id: number,
): PublicCafeProfile | null {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const cafe = data.cafes.find((c) => c.id === id);
  if (cafe === undefined || cafe.match_exclude !== null) return null;

  const documents = new Map<number, PublicDocument>(
    data.documents.map((doc) => [doc.id, doc]),
  );
  const creators = new Map(data.creators.map((c) => [c.id, c.name]));

  const byKey = new Map<string, Candidate[]>();
  for (const mention of data.mentions) {
    if (mention.cafe_id !== id || mention.needs_review) continue;
    const doc = documents.get(mention.document_id);
    const sourceUrl = safeSourceUrl(doc?.url ?? null);
    if (doc === undefined || sourceUrl === null) continue;
    const creator =
      doc.creator_id == null ? null : (creators.get(doc.creator_id) ?? null);
    for (const [key, entry] of Object.entries(mention.attributes)) {
      const text = isBlank(entry.evidence) ? mention.evidence : entry.evidence;
      if (text == null || isBlank(text)) continue;
      const list = byKey.get(key) ?? [];
      list.push({
        quote: {
          text,
          sourceUrl,
          sourceType: doc.source_type,
          sourceName: doc.source_name,
          creator,
          publishedAt: doc.published_at,
        },
        value: entry.value,
        time: timeOf(doc.published_at),
      });
      byKey.set(key, list);
    }
  }

  const attributes = [...byKey.keys()].sort(compareKeys).map((key) => {
    const shown = [...byKey.get(key)!]
      .sort((a, b) => (a.time === b.time ? 0 : a.time < b.time ? 1 : -1))
      .slice(0, MAX_QUOTES_PER_ATTRIBUTE);
    return {
      key,
      label: attributeLabel(key),
      values: [...new Set(shown.map((c) => formatValue(c.value)))],
      quotes: shown.map((c) => c.quote),
    };
  });

  return {
    id: cafe.id,
    name: cafe.name,
    address: cafe.address,
    borough: cafe.borough,
    category: cafe.category,
    website: safeSourceUrl(cafe.website),
    workFriendly: cafe.work_friendly,
    attributes,
  };
}
