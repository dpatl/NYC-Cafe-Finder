// Task 368: the mentions timeline of one cafe: every confirmed mention, newest
// first, with who said it, the quotes and the original address. No page shows it
// yet. Pure, client safe, the input is not changed.

import { safeSourceUrl } from "../cafes/detail";
import type { PublicDataset } from "./data";
import { counted } from "./glance";

export interface TimelineEntry {
  mentionId: number;
  documentId: number;
  /** A contract: other features link to it. */
  anchor: string;
  source: { key: string; label: string };
  who: { key: string; label: string; link: string | null };
  /** `publishedAt` is the stored text, `instant` its milliseconds. */
  date: { publishedAt: string; instant: number } | null;
  quotes: string[];
  url: string | null;
}

export interface CafeTimeline {
  dated: TimelineEntry[];
  undated: TimelineEntry[];
  total: number;
}

type Mention = PublicDataset["mentions"][number];
type Doc = PublicDataset["documents"][number];
type Creator = PublicDataset["creators"][number];

/** A scraping provider's copy of a Google Maps review, not the original. */
const NOT_ORIGINAL_HOST = "maps.firecrawl.dev";

export function mentionAnchor(mentionId: number): string {
  return `mention-${mentionId}`;
}

function sourceOf(doc: Doc | undefined): TimelineEntry["source"] {
  switch (doc?.source_type) {
    case "video":
      if (doc.source_name === "tiktok") {
        return { key: "tiktok", label: "TikTok" };
      }
      if (doc.source_name === "instagram") {
        return { key: "instagram", label: "Instagram" };
      }
      return { key: "video", label: "Video" };
    case "reddit":
      return { key: "reddit", label: "Reddit" };
    case "blog":
      return { key: "blog", label: "Blog" };
    case "review":
      return { key: "review", label: "Review" };
    default:
      return { key: "other", label: "Other" };
  }
}

/** Only the subreddit: any other Reddit handle could be a person. */
function subredditOf(doc: Doc): TimelineEntry["who"] {
  const address = safeSourceUrl(doc.url);
  const name =
    /^r\/(\w+)$/.exec(doc.account_handle ?? "")?.[1] ??
    (address === null
      ? undefined
      : /^\/r\/(\w+)(?:\/|$)/.exec(new URL(address).pathname)?.[1]);
  if (name === undefined) {
    return { key: "reddit", label: "Reddit", link: null };
  }
  return {
    key: `reddit:${name.toLowerCase()}`,
    label: `r/${name}`,
    link: `https://www.reddit.com/r/${name}/`,
  };
}

const withoutWww = (site: string) => site.replace(/^www\./i, "");

/** The account's name as shown, or "" when nothing names it. */
function accountName(doc: Doc, source: string): string {
  const handle = (doc.account_handle ?? "").trim();
  if (source === "tiktok" || source === "instagram") {
    const name = handle.replace(/^@+/, "");
    return name === "" ? "" : `@${name}`;
  }
  if (source !== "blog") return handle;
  if (handle !== "") return withoutWww(handle);
  const address = safeSourceUrl(doc.url);
  return address === null ? "" : withoutWww(new URL(address).hostname);
}

function whoOf(
  doc: Doc | undefined,
  source: TimelineEntry["source"],
  creators: ReadonlyMap<number, Creator>,
): TimelineEntry["who"] {
  if (doc === undefined) return { ...source, link: null };
  if (source.key === "reddit") return subredditOf(doc);

  const link = safeSourceUrl(doc.account_url);
  const creator =
    doc.creator_id === null ? undefined : creators.get(doc.creator_id);
  if (creator !== undefined && creator.name.trim() !== "") {
    return { key: `creator:${creator.id}`, label: creator.name, link };
  }
  const name = accountName(doc, source.key);
  if (name !== "") {
    // Unnamed kinds cover several sites, so the site is part of the key.
    const site =
      source.key === "video" || source.key === "other"
        ? `${source.key}:${doc.source_name ?? ""}`
        : source.key;
    return { key: `${site}:${name.toLowerCase()}`, label: name, link };
  }
  if (source.key === "review" && doc.source_name === "google_maps") {
    return { key: "review:google_maps", label: "Google Maps", link };
  }
  return { ...source, link };
}

function dateOf(doc: Doc | undefined): TimelineEntry["date"] {
  const publishedAt = doc?.published_at ?? null;
  if (publishedAt === null) return null;
  const instant = Date.parse(publishedAt);
  return Number.isNaN(instant) ? null : { publishedAt, instant };
}

/**
 * The mention's own quote, then each attribute quote that is not already
 * contained in an earlier one (ignoring case and spacing).
 */
function quotesOf({ evidence, attributes }: Mention): string[] {
  const quotes: string[] = [];
  const seen: string[] = [];
  const stored = Object.values(attributes).map((one) => one.evidence);
  for (const quote of [evidence, ...stored]) {
    const plain = (quote ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    if (quote === null || plain === "") continue;
    if (seen.some((earlier) => earlier.includes(plain))) continue;
    quotes.push(quote);
    seen.push(plain);
  }
  return quotes;
}

function originalUrl(doc: Doc | undefined): string | null {
  const url = safeSourceUrl(doc?.url ?? null);
  if (url === null || new URL(url).hostname === NOT_ORIGINAL_HOST) return null;
  return url;
}

/**
 * The confirmed mentions of a cafe: `dated` newest first, `undated` apart, ties
 * and undated by mention id. Null for an unknown or match-excluded cafe.
 */
export function cafeTimeline(
  data: PublicDataset,
  cafeId: number,
): CafeTimeline | null {
  const cafe = data.cafes.find((one) => one.id === cafeId);
  if (cafe === undefined || cafe.match_exclude !== null) return null;

  const documents = new Map(data.documents.map((doc) => [doc.id, doc]));
  const creators = new Map(data.creators.map((one) => [one.id, one]));
  const entries = data.mentions
    .filter((mention) => mention.cafe_id === cafeId && counted(mention))
    .sort((a, b) => a.id - b.id)
    .map((mention): TimelineEntry => {
      const doc = documents.get(mention.document_id);
      const source = sourceOf(doc);
      return {
        mentionId: mention.id,
        documentId: mention.document_id,
        anchor: mentionAnchor(mention.id),
        source,
        who: whoOf(doc, source, creators),
        date: dateOf(doc),
        quotes: quotesOf(mention),
        url: originalUrl(doc),
      };
    });
  return {
    // The sort is stable, so equal instants keep the id order.
    dated: entries
      .filter((entry) => entry.date !== null)
      .sort((a, b) => b.date!.instant - a.date!.instant),
    undated: entries.filter((entry) => entry.date === null),
    total: entries.length,
  };
}
