// Task 368: made-up cafes for the mentions timeline, shared by tasks 368 to
// 371 (the fixture has at most 4 mentions on one cafe). Test-only. All text,
// accounts and addresses are invented; only the shapes are real (read-only
// selects, 2026-12-29). Ids start at 970000, so the rows can be added to a copy
// of `fixtures/dataset.json` without a clash.
import type {
  Dataset,
  Mention,
  SourceDocument,
} from "../../src/lib/data/types";
import { cafeRow, creatorRow, documentRow, entry, mentionRow } from "./rows";
import type { Values } from "./summary-sample";

export const TIMELINE_CAFES = {
  /** 11 confirmed mentions (9 dated, 2 undated) and 1 unconfirmed one. */
  busy: 990001,
  none: 990002,
  one: 990003,
  two: 990004,
  /** 2 dated, 1 undated. */
  three: 990005,
  /** Its only mention has `needs_review`, so its timeline is empty. */
  unconfirmed: 990006,
  /** Match-excluded, with a confirmed mention: no timeline at all. */
  excluded: 990007,
} as const;

/** Linked to a TikTok (970001) and an Instagram (970002) document. */
export const TIMELINE_CREATOR = { id: 960001, name: "Nora Beans" } as const;

/** A Reddit person's handle, stored on 970007. It must never be shown. */
export const REDDIT_PERSON = "made_up_person_77";

/** The quote of the busy cafe's unconfirmed mention. It must never be shown. */
export const UNCONFIRMED_QUOTE = "Unconfirmed words about some other cafe";

/** The busy cafe's confirmed mentions in the order the spec asks for. */
export const BUSY_DATED = [
  970003, 970001, 970005, 970006, 970002, 970008, 970011, 970007, 970004,
];
export const BUSY_UNDATED = [970009, 970010];

type Pair = readonly [Mention, SourceDocument];

/** One mention in a document of its own; both get the same id. */
function pair(
  id: number,
  cafe_id: number,
  doc: Partial<SourceDocument>,
  mention: Partial<Mention> = {},
): Pair {
  return [
    mentionRow({ id, document_id: id, cafe_id, ...mention }),
    documentRow({ id, title: `Made-up post ${id}`, ...doc }),
  ];
}

const tiktok = (handle: string, id: number): Partial<SourceDocument> => ({
  source_type: "video",
  source_name: "tiktok",
  url: `https://www.tiktok.com/@${handle}/video/${id}`,
  account_handle: handle,
  account_url: `https://www.tiktok.com/@${handle}`,
});

const instagram = (handle: string, id: number): Partial<SourceDocument> => ({
  source_type: "video",
  source_name: "instagram",
  url: `https://www.instagram.com/reel/${id}/`,
  account_handle: handle,
  account_url: `https://www.instagram.com/${handle}/`,
});

const reddit = (name: string, id: number): Partial<SourceDocument> => ({
  source_type: "reddit",
  source_name: "reddit",
  url: `https://www.reddit.com/r/${name}/comments/${id}/`,
  media_kind: "text",
});

const blog = (host: string, id: number): Partial<SourceDocument> => ({
  source_type: "blog",
  source_name: host,
  url: `https://${host}/best-cafes-${id}`,
  media_kind: "text",
  account_handle: host,
  account_url: `https://${host}/`,
});

function pairs(): Pair[] {
  const { busy, one, two, three, unconfirmed, excluded } = TIMELINE_CAFES;
  return [
    pair(
      970001,
      busy,
      {
        ...tiktok("nora.beans", 970001),
        creator_id: TIMELINE_CREATOR.id,
        published_at: "2026-11-20T12:00:00+00:00",
      },
      { evidence: "The Café has the best window seats ☕" },
    ),
    pair(
      970002,
      busy,
      {
        ...instagram("norabeans_nyc", 970002),
        creator_id: TIMELINE_CREATOR.id,
        published_at: "2026-08-02T09:30:00+00:00",
      },
      { evidence: "Quiet corner, strong wifi" },
    ),
    // The same handle on two sites, with no creator: two accounts.
    pair(
      970003,
      busy,
      {
        ...tiktok("cafe_hopper", 970003),
        // A later instant than 970001, though its text sorts earlier.
        published_at: "2026-11-20T08:00:00-05:00",
      },
      { evidence: "Go early, it fills up by noon" },
    ),
    pair(
      970004,
      busy,
      {
        ...instagram("cafe_hopper", 970004),
        published_at: "2021-05-05T05:05:05+00:00",
      },
      // No quote at all.
      { evidence: null, attributes: { wifi: entry("available", null) } },
    ),
    // One instant, twice; the subreddit from the handle, then the address.
    pair(
      970005,
      busy,
      {
        ...reddit("AskNYC", 970005),
        account_handle: "r/AskNYC",
        account_url: "https://www.reddit.com/r/AskNYC/",
        published_at: "2026-09-09T10:00:00+00:00",
      },
      { evidence: "100% worth it (bring a charger)" },
    ),
    pair(
      970006,
      busy,
      {
        ...reddit("AskNYC", 970006),
        published_at: "2026-09-09T12:00:00+02:00",
      },
      { evidence: "I study there every week" },
    ),
    pair(
      970007,
      busy,
      {
        ...reddit("Brooklyn", 970007),
        account_handle: REDDIT_PERSON,
        account_url: `https://www.reddit.com/user/${REDDIT_PERSON}/`,
        published_at: "2023-01-29T16:30:27+00:00",
      },
      { evidence: "Nobody rushes you out" },
    ),
    // Extra attribute quotes: two repeats, two that say something new.
    pair(
      970008,
      busy,
      {
        ...blog("www.slow-pour.example", 970008),
        published_at: "2025-08-22T17:27:24.698+00:00",
      },
      {
        evidence: "It’s open from 7 am to 8 pm, with plenty of seats",
        attributes: {
          opens: entry("07:00", "It’s open from 7 am to 8 pm"),
          wifi: entry("good", "free WiFi and a few power outlets"),
          outlets: entry("few", "Free  wifi and a few power outlets"),
          vibe: entry("cozy", "Dim lights and a long communal table"),
        },
      },
    ),
    pair(
      970009,
      busy,
      {
        ...blog("www.crumb-notes.example", 970009),
        account_handle: null,
        account_url: null,
        published_at: null,
      },
      { evidence: "Must try: corn cookie" },
    ),
    // A site name of more than 40 characters.
    pair(
      970010,
      busy,
      {
        ...blog("the-very-long-coffee-notebook-of-new-york.example", 970010),
        published_at: null,
      },
      { evidence: "Wifi is slow on weekends" },
    ),
    pair(
      970011,
      busy,
      {
        source_type: "review",
        source_name: "google_maps",
        url: "https://maps.firecrawl.dev/place/0x0%3A0x970011",
        media_kind: "text",
        published_at: "2024-07-31T16:12:38+00:00",
      },
      { evidence: "Friendly staff and quiet music" },
    ),
    pair(
      970012,
      busy,
      {
        ...tiktok("someone_else", 970012),
        published_at: "2026-12-01T00:00:00+00:00",
      },
      { evidence: UNCONFIRMED_QUOTE, needs_review: true },
    ),
    pair(
      970101,
      one,
      { ...blog("tiny-cups.example", 970101), published_at: null },
      { evidence: "A small room with good light" },
    ),
    pair(970201, two, tiktok("cafe_hopper", 970201), {
      evidence: "Two outlets by the door",
    }),
    pair(
      970202,
      two,
      { ...reddit("Queens", 970202), account_handle: "r/Queens" },
      { evidence: "Laptops are fine on weekdays" },
    ),
    pair(
      970301,
      three,
      {
        ...reddit("astoria", 970301),
        published_at: "2025-02-02T02:02:02+00:00",
      },
      { evidence: "Best iced latte in the area" },
    ),
    pair(
      970302,
      three,
      {
        ...instagram("matcha_maps", 970302),
        published_at: "2026-02-02T02:02:02+00:00",
      },
      { evidence: "Matcha and long tables" },
    ),
    pair(
      970303,
      three,
      { ...blog("tiny-cups.example", 970303), published_at: null },
      { evidence: "Closes early on Sunday" },
    ),
    pair(970401, unconfirmed, tiktok("someone_else", 970401), {
      evidence: UNCONFIRMED_QUOTE,
      needs_review: true,
    }),
    pair(970501, excluded, tiktok("cafe_hopper", 970501), {
      evidence: "Not a cafe after all",
    }),
  ];
}

/** Fresh rows on every call, in the owner's full shape. */
export function timelineSample(): Dataset {
  const all = pairs();
  const cafes = Object.entries(TIMELINE_CAFES).map(([name, id]) =>
    cafeRow({
      id,
      name: `Timeline Sample ${name}`,
      match_exclude: name === "excluded" ? "not_a_cafe" : null,
    }),
  );
  const mentions = all.map(([mention]) => mention);
  const documents = all.map(([, document]) => document);
  const creators = [
    creatorRow({
      ...TIMELINE_CREATOR,
      tiktok_handle: "nora.beans",
      instagram_handle: "norabeans_nyc",
    }),
  ];
  return {
    meta: {
      generated_at: "2026-12-29T00:00:00+00:00",
      origin: "fixture",
      counts: {
        cafes: cafes.length,
        mentions: mentions.length,
        documents: documents.length,
        creators: creators.length,
        matchReviews: 0,
      },
    },
    cafes,
    mentions,
    documents,
    creators,
    matchReviews: [],
  };
}

// --- Task 380: cafes for the summary facts (`cafe-overview.ts`) ---
//
// A data set of its own, so the timeline cafes above stay as they are. Cafe ids
// start at 990101 and mention and document ids at 980001: no clash with the
// fixture or with `timelineSample()`.

export const OVERVIEW_CAFES = {
  /** Exactly 2 facts and 2 documents; one document holds both facts. */
  atFloor: 990101,
  /** 1 fact (said twice) and 2 documents. */
  oneFact: 990102,
  /** 2 facts and 2 mentions, in 1 document. */
  oneDocument: 990103,
  /** 2 facts and 2 documents only when the unconfirmed mention counts. */
  unconfirmed: 990104,
  /** 1 descriptive fact beside opens, closes and open_late. */
  hoursOnly: 990105,
  /** Outlets many and few; nothing else is bad. */
  disputed: 990106,
  /** Above the floor, with no bad value. */
  noBad: 990107,
  /** 3 positive, 1 of each other sentiment, 1 unstated. */
  sentiments: 990108,
  /** No mention at all, but marked work friendly by the city list. */
  workFriendlyOnly: 990109,
} as const;

export interface OverviewMention {
  values?: Values;
  sentiment?: string | null;
  /** Mentions with the same number share a document. Default: its own. */
  doc?: number;
  needsReview?: boolean;
}

/** Mentions of one cafe, numbered from `first`. */
export function overviewMentions(
  cafeId: number,
  first: number,
  mentions: readonly OverviewMention[],
): Mention[] {
  return mentions.map((one, i) =>
    mentionRow({
      id: first + i,
      document_id: first + (one.doc ?? i),
      cafe_id: cafeId,
      attributes: Object.fromEntries(
        Object.entries(one.values ?? {}).map(([key, value]) => [
          key,
          entry(value, "a made-up quote"),
        ]),
      ),
      sentiment: one.sentiment === undefined ? "positive" : one.sentiment,
      needs_review: one.needsReview ?? false,
    }),
  );
}

const OVERVIEW_ROWS: Readonly<
  Record<keyof typeof OVERVIEW_CAFES, readonly OverviewMention[]>
> = {
  atFloor: [{ values: { wifi: "good", outlets: "few" } }, {}],
  oneFact: [{ values: { wifi: "good" } }, { values: { wifi: "good" } }],
  oneDocument: [
    { values: { wifi: "none" }, doc: 0 },
    { values: { seating: "ample" }, doc: 0 },
  ],
  unconfirmed: [
    { values: { noise: "quiet" } },
    { values: { wifi: "none" }, sentiment: "negative", needsReview: true },
  ],
  hoursOnly: [
    { values: { opens: "07:00", closes: "22:00", open_late: true } },
    { values: { vibe: ["cozy"] } },
  ],
  disputed: [
    { values: { outlets: "many" } },
    { values: { outlets: "few" }, sentiment: "mixed" },
    { values: { noise: "quiet" } },
  ],
  noBad: [
    { values: { wifi: "good", vibe: ["cozy", "plants"] } },
    { values: { what_to_order: ["guava croissant"], crowding: "busy" } },
  ],
  sentiments: [
    { values: { wifi: "good" } },
    { values: { seating: "limited" }, sentiment: "mixed" },
    { sentiment: "neutral" },
    { sentiment: "negative" },
    { sentiment: null },
    {},
    {},
  ],
  workFriendlyOnly: [],
};

/** Fresh rows on every call, in the owner's full shape. */
export function overviewSample(): Dataset {
  const names = Object.keys(OVERVIEW_CAFES) as (keyof typeof OVERVIEW_CAFES)[];
  const cafes = names.map((name) =>
    cafeRow({
      id: OVERVIEW_CAFES[name],
      name: `Overview Sample ${name}`,
      work_friendly: name === "workFriendlyOnly" ? true : null,
    }),
  );
  const mentions = names.flatMap((name, i) =>
    overviewMentions(
      OVERVIEW_CAFES[name],
      980001 + 100 * i,
      OVERVIEW_ROWS[name],
    ),
  );
  const documents = [...new Set(mentions.map((one) => one.document_id))].map(
    (id) => documentRow({ id, title: `Made-up post ${id}` }),
  );
  return {
    meta: {
      generated_at: "2026-12-29T00:00:00+00:00",
      origin: "fixture",
      counts: {
        cafes: cafes.length,
        mentions: mentions.length,
        documents: documents.length,
        creators: 0,
        matchReviews: 0,
      },
    },
    cafes,
    mentions,
    documents,
    creators: [],
    matchReviews: [],
  };
}
