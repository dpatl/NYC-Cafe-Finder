// @vitest-environment node
//
// Task 368: the mentions timeline model, acceptance criteria 1 to 10 and 12.
// Criterion 11 (the public columns) is in `data.test.ts`. No network.
//
// Surface assumed: `web/src/lib/public/timeline.ts` exports
// `cafeTimeline(data, cafeId)` and `mentionAnchor(mentionId)`, with the shapes
// below. It is imported by path so the type-check passes before the file
// exists. `server-only` is deliberately NOT mocked: the real package throws
// here, so these tests also fail if the module pulls in a server-only file.
//
// Left open by the spec, so not decided here: the text of the keys, the order
// of the attribute quotes among themselves, and whether a quote with odd
// spacing is tidied.
//
// Real data (read-only selects on `cafe_mentions`, `documents`, `cafes`,
// 2026-12-29, 523 confirmed mentions): every subreddit and every blog host
// that has one, and the shape of the quotes (up to 8 attribute quotes, many
// equal to the mention's own; curly quotes and dashes). Videos have a handle
// without "@"; reviews have no account. No person's handle was copied.
//
// Writes: none, the module is pure. "Same load twice" becomes: shuffled and
// repeated calls on a deep-frozen input give equal results.
import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { readWeb, webPath } from "../../../tests/helpers/repo";
import {
  cafeRow,
  creatorRow,
  deepFreeze,
  documentRow,
  entry,
  loadFixture,
  mentionRow,
} from "../../../tests/helpers/rows";
import {
  BUSY_DATED,
  BUSY_UNDATED,
  REDDIT_PERSON,
  TIMELINE_CAFES,
  TIMELINE_CREATOR,
  timelineSample,
  UNCONFIRMED_QUOTE,
} from "../../../tests/helpers/timeline-sample";
import { datasetSchema } from "../data/schema";
import type { Creator, Dataset, Mention, SourceDocument } from "../data/types";
import type { PublicDataset } from "./data";

const MODULE = "src/lib/public/timeline.ts";

interface Entry {
  mentionId: number;
  documentId: number;
  anchor: string;
  source: { key: string; label: string };
  who: { key: string; label: string; link: string | null };
  /** `publishedAt` is the stored text, `instant` its milliseconds. */
  date: { publishedAt: string; instant: number } | null;
  quotes: string[];
  url: string | null;
}

interface Timeline {
  dated: Entry[];
  undated: Entry[];
  total: number;
}

interface TimelineModule {
  cafeTimeline(data: PublicDataset, cafeId: number): Timeline | null;
  mentionAnchor(mentionId: number): string;
}

let loaded: Partial<TimelineModule> = {};

beforeAll(async () => {
  const file = webPath(MODULE);
  if (existsSync(file)) {
    loaded = (await import(/* @vite-ignore */ file)) as TimelineModule;
  }
});

function exported<K extends keyof TimelineModule>(name: K): TimelineModule[K] {
  const found = loaded[name];
  if (typeof found !== "function") {
    throw new Error(`Expected web/${MODULE} to export ${name}`);
  }
  return found as TimelineModule[K];
}

const cafeTimeline: TimelineModule["cafeTimeline"] = (data, id) =>
  exported("cafeTimeline")(data, id);

function timelineOf(data: PublicDataset, id: number): Timeline {
  const timeline = cafeTimeline(data, id);
  if (timeline === null) throw new Error(`cafe ${id} gave null`);
  return timeline;
}

const everyEntry = ({ dated, undated }: Timeline): Entry[] => [
  ...dated,
  ...undated,
];
const idsOf = (entries: readonly Entry[]): number[] =>
  entries.map((one) => one.mentionId);
const ascending = (ids: readonly number[]): number[] =>
  [...ids].sort((a, b) => a - b);

function datasetOf(
  mentions: Mention[],
  documents: SourceDocument[],
  creators: Creator[] = [],
): Dataset {
  const sample = timelineSample();
  return { ...sample, cafes: [cafeRow()], mentions, documents, creators };
}

/** The entry of a cafe's only mention, in a document with these fields. */
function entryOf(
  doc: Partial<SourceDocument>,
  mention: Partial<Mention> = {},
  creators: Creator[] = [],
): Entry {
  const timeline = timelineOf(
    datasetOf([mentionRow(mention)], [documentRow(doc)], creators),
    1,
  );
  const all = everyEntry(timeline);
  expect(all).toHaveLength(1);
  return all[0]!;
}

const REDDIT = { source_type: "reddit", source_name: "reddit" } as const;
const TIKTOK = { source_type: "video", source_name: "tiktok" } as const;
const INSTAGRAM = { source_type: "video", source_name: "instagram" } as const;
const BLOG = { source_type: "blog", source_name: "notes.example" } as const;
const REVIEW = { source_type: "review", source_name: "google_maps" } as const;

function expectSubreddit(who: Entry["who"], name: string): void {
  expect(who.label).toBe(`r/${name}`);
  expect(who.link).not.toBeNull();
  const link = new URL(who.link!);
  expect(link.protocol).toBe("https:");
  expect(link.hostname).toMatch(/^(www\.)?reddit\.com$/);
  expect(link.pathname.replace(/\/$/, "")).toBe(`/r/${name}`);
}

/** Both data sets, as one list of (name, rows). */
const SETS: ReadonlyArray<readonly [string, () => Dataset]> = [
  ["fixture", loadFixture],
  ["timeline sample", timelineSample],
];

const eligible = (data: Dataset) =>
  data.cafes.filter((cafe) => cafe.match_exclude === null);

/** Counted here, without the module: the confirmed mentions of a cafe. */
const confirmedOf = (data: Dataset, cafeId: number): Mention[] =>
  data.mentions.filter(
    (mention) => mention.cafe_id === cafeId && mention.needs_review === false,
  );

describe("the shared timeline sample", () => {
  it("passes the dataset schema and shares no id with the fixture", () => {
    const sample = timelineSample();
    expect(() => datasetSchema.parse(sample)).not.toThrow();
    const fixture = loadFixture();
    for (const key of ["cafes", "mentions", "documents", "creators"] as const) {
      const taken = new Set(fixture[key].map((row) => row.id));
      const ids = sample[key].map((row) => row.id);
      expect(new Set(ids).size, key).toBe(ids.length);
      expect(ids.filter((id) => taken.has(id))).toEqual([]);
    }
  });

  it("has cafes with 0, 1, 2, 3 and at least 8 confirmed mentions", () => {
    const sample = timelineSample();
    const count = (id: number) => confirmedOf(sample, id).length;
    const { busy, none, one, two, three, unconfirmed } = TIMELINE_CAFES;
    expect([none, one, two, three, unconfirmed].map(count)).toEqual([
      0, 1, 2, 3, 0,
    ]);
    expect(count(busy)).toBe(BUSY_DATED.length + BUSY_UNDATED.length);
    expect(count(busy)).toBeGreaterThanOrEqual(8);
  });
});

describe("criterion 1: every confirmed mention, exactly once", () => {
  it.each(SETS)("sweep over every eligible cafe of the %s", (_name, load) => {
    const data = load();
    let seen = 0;
    for (const cafe of eligible(data)) {
      const timeline = timelineOf(data, cafe.id);
      const expected = confirmedOf(data, cafe.id).map((one) => one.id);
      expect(ascending(idsOf(everyEntry(timeline)))).toEqual(
        ascending(expected),
      );
      expect(timeline.total).toBe(expected.length);
      seen += expected.length;
    }
    expect(seen).toBeGreaterThan(15);
  });

  it("a cafe with no mentions gives empty lists and 0", () => {
    expect(timelineOf(timelineSample(), TIMELINE_CAFES.none)).toEqual({
      dated: [],
      undated: [],
      total: 0,
    });
  });

  it.each([0, -1, 1.5, Number.NaN, 123456789])(
    "the unknown id %s gives null",
    (id) => {
      expect(cafeTimeline(timelineSample(), id)).toBeNull();
    },
  );

  it("every match-excluded cafe gives null, also with a confirmed mention", () => {
    expect(cafeTimeline(timelineSample(), TIMELINE_CAFES.excluded)).toBeNull();
    const fixture = loadFixture();
    const excluded = fixture.cafes.filter((one) => one.match_exclude !== null);
    expect(excluded).toHaveLength(4);
    for (const cafe of excluded) {
      expect(cafeTimeline(fixture, cafe.id)).toBeNull();
    }
  });

  it("two mentions in one document are two entries", () => {
    const { dated, total } = timelineOf(
      datasetOf(
        [
          mentionRow({ id: 2, evidence: "second" }),
          mentionRow({ id: 1, evidence: "first" }),
        ],
        [documentRow()],
      ),
      1,
    );
    expect(total).toBe(2);
    expect(dated.map((one) => [one.mentionId, one.documentId])).toEqual([
      [1, 10],
      [2, 10],
    ]);
    expect(dated.map((one) => one.quotes)).toEqual([["first"], ["second"]]);
  });

  it("a mention whose document is missing still gives an entry", () => {
    const { undated, total } = timelineOf(datasetOf([mentionRow()], []), 1);
    expect(total).toBe(1);
    expect(undated).toHaveLength(1);
    expect(undated[0]).toMatchObject({
      mentionId: 1000,
      documentId: 10,
      date: null,
      url: null,
      quotes: ["the mention's own quote"],
    });
    expect(undated[0]!.who.label.trim()).not.toBe("");
  });
});

describe("criterion 2: unconfirmed mentions and those of another cafe stay out", () => {
  it("the busy cafe leaves out its needs_review mention", () => {
    const timeline = timelineOf(timelineSample(), TIMELINE_CAFES.busy);
    expect(idsOf(everyEntry(timeline))).not.toContain(970012);
    expect(JSON.stringify(timeline)).not.toContain(UNCONFIRMED_QUOTE);
  });

  it("a cafe with only unconfirmed mentions is empty", () => {
    expect(timelineOf(timelineSample(), TIMELINE_CAFES.unconfirmed)).toEqual({
      dated: [],
      undated: [],
      total: 0,
    });
  });

  it("one document that names two cafes gives each cafe its own mention", () => {
    const data = {
      ...datasetOf(
        [
          mentionRow({ id: 1, cafe_id: 1 }),
          mentionRow({ id: 2, cafe_id: 2 }),
          mentionRow({ id: 3, cafe_id: null }),
        ],
        [documentRow()],
      ),
      cafes: [cafeRow({ id: 1 }), cafeRow({ id: 2 })],
    };
    expect(idsOf(everyEntry(timelineOf(data, 1)))).toEqual([1]);
    expect(idsOf(everyEntry(timelineOf(data, 2)))).toEqual([2]);
  });
});

describe("criterion 3: order and dates", () => {
  it("the busy cafe: newest first by instant across UTC offsets, ties by id", () => {
    const timeline = timelineOf(timelineSample(), TIMELINE_CAFES.busy);
    expect(idsOf(timeline.dated)).toEqual(BUSY_DATED);
    expect(idsOf(timeline.undated)).toEqual(BUSY_UNDATED);
  });

  it("a date holds the stored text and its instant", () => {
    const published_at = "2026-11-20T08:00:00-05:00";
    expect(entryOf({ published_at }).date).toEqual({
      publishedAt: published_at,
      instant: Date.UTC(2026, 10, 20, 13),
    });
  });

  it.each([null, "", "   ", "not a date", "2026-13-45T00:00:00+00:00"])(
    "published_at %j: undated, and collected_at is not used instead",
    (published_at) => {
      const data = datasetOf(
        [mentionRow()],
        [
          documentRow({
            published_at,
            collected_at: "2026-11-27T00:55:51+00:00",
          }),
        ],
      );
      const { dated, undated } = timelineOf(data, 1);
      expect(dated).toEqual([]);
      expect(undated.map((one) => one.date)).toEqual([null]);
      expect(JSON.stringify(undated)).not.toContain("2026-11-27");
    },
  );

  it("the first instant of 1970 is a date", () => {
    expect(
      entryOf({ published_at: "1970-01-01T00:00:00+00:00" }).date?.instant,
    ).toBe(0);
  });

  it("ids are compared as numbers, dated and undated", () => {
    const mentions = [1000, 9, 101, 20].map((id) => mentionRow({ id }));
    const order = [9, 20, 101, 1000];
    const same = timelineOf(datasetOf(mentions, [documentRow()]), 1);
    expect(idsOf(same.dated)).toEqual(order);
    const none = timelineOf(
      datasetOf(mentions, [documentRow({ published_at: null })]),
      1,
    );
    expect(idsOf(none.undated)).toEqual(order);
  });

  it.each(SETS)("sweep over the %s", (_name, load) => {
    const data = load();
    const stored = new Map(
      data.documents.map((doc) => [doc.id, doc.published_at]),
    );
    for (const cafe of eligible(data)) {
      const { dated, undated } = timelineOf(data, cafe.id);
      for (const one of dated) {
        const publishedAt = stored.get(one.documentId)!;
        expect(one.date).toEqual({
          publishedAt,
          instant: Date.parse(publishedAt),
        });
      }
      const sorted = [...dated].sort(
        (a, b) =>
          b.date!.instant - a.date!.instant || a.mentionId - b.mentionId,
      );
      expect(idsOf(dated)).toEqual(idsOf(sorted));
      for (const one of undated) {
        expect(one.date).toBeNull();
        expect(stored.get(one.documentId)).toBeNull();
      }
      expect(idsOf(undated)).toEqual(ascending(idsOf(undated)));
    }
  });
});

describe("criterion 4: source labels", () => {
  const KNOWN = [
    [TIKTOK, "TikTok"],
    [INSTAGRAM, "Instagram"],
    [REDDIT, "Reddit"],
    [BLOG, "Blog"],
    [REVIEW, "Review"],
  ] as const;

  it.each(KNOWN)("%j is %s", (doc, label) => {
    expect(entryOf(doc).source.label).toBe(label);
  });

  it("each source has its own key, the same for every site of that kind", () => {
    const keys = KNOWN.map(([doc]) => entryOf(doc).source.key);
    expect(new Set(keys).size).toBe(KNOWN.length);
    for (const key of keys) expect(key.trim()).not.toBe("");
    expect(entryOf({ ...BLOG, source_name: "other.example" }).source).toEqual(
      entryOf(BLOG).source,
    );
  });

  it.each([null, "", "vimeo", "some_new_site", "constructor", "__proto__"])(
    "a video from the unknown site %j is a Video",
    (source_name) => {
      expect(entryOf({ source_type: "video", source_name }).source.label).toBe(
        "Video",
      );
    },
  );

  it.each([
    "podcast",
    "news_letter",
    "",
    "  ",
    "constructor",
    "__proto__",
    "toString",
  ])("the unknown source type %j is Other", (source_type) => {
    // "tiktok" as the name of something that is not a video says nothing.
    for (const source_name of [null, "some_name", "tiktok"]) {
      expect(entryOf({ source_type, source_name }).source.label).toBe("Other");
    }
  });
});

describe("criterion 5: Reddit is always the subreddit", () => {
  /** Every subreddit with a confirmed mention, 2026-12-29. */
  const SUBREDDITS =
    "AskNYC astoria bronx Brooklyn Bushwick eastvillage FoodNYC Greenpoint Harlem jacksonheights longislandcity NYCbitcheswithtaste parkslope Queens ridgewood statenisland uppereastside Upperwestside williamsburg".split(
      " ",
    );

  it.each(SUBREDDITS)("r/%s from the handle and from the address", (name) => {
    const url = `https://www.reddit.com/r/${name}/comments/1gwlvb0/`;
    const fromHandle = entryOf({
      ...REDDIT,
      url: "https://redd.it/1gwlvb0",
      account_handle: `r/${name}`,
      account_url: `https://www.reddit.com/r/${name}/`,
    }).who;
    const fromAddress = entryOf({ ...REDDIT, url }).who;
    expectSubreddit(fromHandle, name);
    expect(fromAddress).toEqual(fromHandle);
  });

  it("sweep: every Reddit mention of the fixture, from its address", () => {
    const data = loadFixture();
    const docs = new Map(data.documents.map((doc) => [doc.id, doc]));
    let seen = 0;
    for (const cafe of eligible(data)) {
      for (const one of everyEntry(timelineOf(data, cafe.id))) {
        const doc = docs.get(one.documentId)!;
        if (doc.source_type !== "reddit") continue;
        expect(doc.account_handle).toBeNull();
        expectSubreddit(one.who, doc.url!.split("/")[4]!);
        seen += 1;
      }
    }
    expect(seen).toBe(5);
  });

  it.each([
    REDDIT_PERSON,
    `u/${REDDIT_PERSON}`,
    `/u/${REDDIT_PERSON}`,
    `@${REDDIT_PERSON}`,
    `user/${REDDIT_PERSON}`,
    `r/AskNYC/../../user/${REDDIT_PERSON}`,
    `r/ ${REDDIT_PERSON}`,
    `${REDDIT_PERSON} r/AskNYC`,
  ])("the handle %j is never output", (account_handle) => {
    const person = {
      ...REDDIT,
      account_handle,
      account_url: `https://www.reddit.com/user/${REDDIT_PERSON}/`,
    };
    const known = entryOf({
      ...person,
      url: "https://www.reddit.com/r/Brooklyn/comments/10obpc0/",
    });
    expectSubreddit(known.who, "Brooklyn");
    expect(JSON.stringify(known)).not.toContain(REDDIT_PERSON);

    const unknown = entryOf({ ...person, url: "https://redd.it/10obpc0" });
    expect(unknown.who).toMatchObject({ label: "Reddit", link: null });
    expect(JSON.stringify(unknown)).not.toContain(REDDIT_PERSON);
  });

  it.each([null, "", "  ", "r/"])(
    "the handle %j and no address give Reddit, with no link",
    (account_handle) => {
      expect(
        entryOf({ ...REDDIT, account_handle, url: null }).who,
      ).toMatchObject({ label: "Reddit", link: null });
    },
  );

  it("a linked creator does not replace the subreddit", () => {
    const one = entryOf(
      { ...REDDIT, account_handle: "r/AskNYC", creator_id: 100 },
      {},
      [creatorRow()],
    );
    expectSubreddit(one.who, "AskNYC");
  });
});

describe("criterion 6: who said it", () => {
  const account_url = "https://www.tiktok.com/@cafe_hopper";

  it("a linked creator gives the creator's name, linked to the account", () => {
    const { who } = entryOf(
      {
        ...TIKTOK,
        creator_id: 100,
        account_handle: "cafe_hopper",
        account_url,
      },
      {},
      [creatorRow({ id: 99, name: "Somebody Else" }), creatorRow()],
    );
    expect(who).toMatchObject({ label: "Test Creator", link: account_url });
  });

  it.each([
    ["there is no creator", null, []],
    ["the creator's row is missing", 100, []],
    ["the creator's name is blank", 100, [creatorRow({ name: "  " })]],
  ])("the account handle when %s", (_label, creator_id, creators) => {
    for (const doc of [TIKTOK, INSTAGRAM]) {
      for (const account_handle of ["cafe_hopper", "@cafe_hopper"]) {
        const { who } = entryOf(
          { ...doc, creator_id, account_handle, account_url },
          {},
          creators,
        );
        expect(who).toMatchObject({ label: "@cafe_hopper", link: account_url });
      }
    }
  });

  /** Every blog with a confirmed mention, 2026-12-29: handle = host. */
  const BLOGS =
    "bkcarrollgardensrental.com brewatlas.co coffeeroamer.com easymeets-app.com nyunews.com polomaps.com studynearby.com theworkingline.com www.belaroundtheworld.com www.ienyc.edu www.newyorkeatsguide.com www.thedenizenco.com www.theglobalcircle.com www.theinfatuation.com www.westsiderag.com".split(
      " ",
    );

  it.each(BLOGS)("the blog %s, with and without a handle", (host) => {
    const doc = { ...BLOG, source_name: host, url: `https://${host}/cafes` };
    const label = host.replace("www.", "");
    const link = `https://${host}/`;
    expect(
      entryOf({ ...doc, account_handle: host, account_url: link }).who,
    ).toMatchObject({ label, link });
    for (const account_handle of [null, "", " "]) {
      expect(entryOf({ ...doc, account_handle }).who).toMatchObject({
        label,
        link: null,
      });
    }
  });

  it("only a leading www. is dropped from a site name", () => {
    const { who } = entryOf({ ...BLOG, url: "https://my-www.blog.example/a" });
    expect(who.label).toBe("my-www.blog.example");
  });

  it("a Google Maps review without an account is Google Maps", () => {
    expect(entryOf(REVIEW).who).toMatchObject({
      label: "Google Maps",
      link: null,
    });
  });

  it.each([
    [TIKTOK, "TikTok"],
    [INSTAGRAM, "Instagram"],
    [{ ...BLOG, url: null }, "Blog"],
    [{ ...BLOG, url: "not an address" }, "Blog"],
    [{ source_type: "review", source_name: "other_reviews" }, "Review"],
    [{ source_type: "podcast", source_name: "some_show" }, "Other"],
  ])("nothing known about %j: the source label %s", (doc, label) => {
    for (const account_handle of [null, "", " \t"]) {
      expect(entryOf({ ...doc, account_handle }).who.label).toBe(label);
    }
  });

  it.each([
    null,
    "",
    "javascript:alert(1)",
    " JavaScript:alert(1)",
    "data:text/html,x",
    "//evil.example/a",
    "www.tiktok.com/@cafe_hopper",
    "ftp://files.example/a",
    "https://",
  ])("the account address %j gives a null link", (unsafe) => {
    for (const creator_id of [null, 100]) {
      const { who } = entryOf(
        {
          ...TIKTOK,
          creator_id,
          account_handle: "cafe_hopper",
          account_url: unsafe,
        },
        {},
        [creatorRow()],
      );
      expect(who.link).toBeNull();
    }
  });

  describe("keys", () => {
    const keyOf = (doc: Partial<SourceDocument>, creators: Creator[] = []) =>
      entryOf(doc, {}, creators).who.key;

    it("two accounts of one creator share a key", () => {
      const creators = [creatorRow()];
      const a = { ...TIKTOK, creator_id: 100, account_handle: "one" };
      const b = { ...INSTAGRAM, creator_id: 100, account_handle: "two" };
      expect(keyOf(a, creators)).toBe(keyOf(b, creators));
    });

    it("two creators with the same name do not", () => {
      const creators = [creatorRow({ id: 100 }), creatorRow({ id: 101 })];
      expect(keyOf({ creator_id: 100 }, creators)).not.toBe(
        keyOf({ creator_id: 101 }, creators),
      );
    });

    it("one handle on two sites without a creator gives two keys", () => {
      const account_handle = "cafe_hopper";
      expect(keyOf({ ...TIKTOK, account_handle })).not.toBe(
        keyOf({ ...INSTAGRAM, account_handle }),
      );
    });

    it("the same account in two documents has one key; another account another", () => {
      const first = { ...TIKTOK, account_handle: "cafe_hopper" };
      expect(keyOf({ ...first, id: 10, title: "again" })).toBe(keyOf(first));
      expect(keyOf({ ...first, account_handle: "cafe_hop" })).not.toBe(
        keyOf(first),
      );
    });

    it("the busy cafe has 9 accounts over its 11 mentions", () => {
      const all = everyEntry(timelineOf(timelineSample(), TIMELINE_CAFES.busy));
      const key = new Map(all.map((one) => [one.mentionId, one.who.key]));
      expect(new Set(key.values()).size).toBe(9);
      expect(key.get(970001)).toBe(key.get(970002));
      expect(key.get(970005)).toBe(key.get(970006));
    });
  });

  it("the busy cafe, by mention", () => {
    const all = everyEntry(timelineOf(timelineSample(), TIMELINE_CAFES.busy));
    const labels = Object.fromEntries(
      all.map((one) => [one.mentionId, one.who.label]),
    );
    expect(labels).toEqual({
      970001: TIMELINE_CREATOR.name,
      970002: TIMELINE_CREATOR.name,
      970003: "@cafe_hopper",
      970004: "@cafe_hopper",
      970005: "r/AskNYC",
      970006: "r/AskNYC",
      970007: "r/Brooklyn",
      970008: "slow-pour.example",
      970009: "crumb-notes.example",
      970010: "the-very-long-coffee-notebook-of-new-york.example",
      970011: "Google Maps",
    });
  });

  it("sweep: 1,920 combinations of stored values all give a sound entry", () => {
    const creators = [creatorRow(), creatorRow({ id: 101, name: " " })];
    const kinds = [
      ...[TIKTOK, INSTAGRAM, REDDIT, BLOG, REVIEW],
      { source_type: "video", source_name: null },
      { source_type: "new_kind", source_name: "raw_key" },
      { source_type: "", source_name: "" },
    ];
    const handles = [null, "", " ", "person_x", "@person_x", "r/AskNYC"];
    const addresses = [
      null,
      "",
      "javascript:x()",
      "https://a.example/r/bronx/",
    ];
    const mentions: Mention[] = [];
    const documents: SourceDocument[] = [];
    for (const kind of kinds)
      for (const account_handle of handles)
        for (const url of addresses)
          for (const account of [null, "javascript:x()"])
            for (const creator_id of [null, 100, 101, 999, 0]) {
              const id = documents.length + 1;
              documents.push(
                documentRow({
                  ...{ id, ...kind, account_handle, url, creator_id },
                  account_url: account,
                }),
              );
              mentions.push(mentionRow({ id, document_id: id }));
            }
    const timeline = timelineOf(datasetOf(mentions, documents, creators), 1);
    expect(timeline.total).toBe(1920);
    const docs = new Map(documents.map((doc) => [doc.id, doc]));
    for (const { documentId, who, source, url } of everyEntry(timeline)) {
      const doc = docs.get(documentId)!;
      const about = JSON.stringify(doc);
      expect(who.label.trim(), about).not.toBe("");
      expect(who.key.trim(), about).not.toBe("");
      expect(who.label, about).not.toMatch(/null|undefined|raw_key|new_kind/);
      expect(source.label, about).toMatch(/^[A-Z][A-Za-z ]*$/);
      for (const link of [who.link, url]) {
        if (link !== null) expect(link, about).toMatch(/^https?:\/\//);
      }
      if (doc.source_type === "reddit") {
        expect(JSON.stringify(who), about).not.toContain("person_x");
      }
    }
  });
});

describe("criterion 7: quotes", () => {
  const quotesOf = (
    evidence: string | null,
    ...attributes: Array<string | null>
  ): string[] =>
    entryOf(
      {},
      {
        evidence,
        attributes: Object.fromEntries(
          attributes.map((quote, n) => [`key_${n}`, entry("yes", quote)]),
        ),
      },
    ).quotes;

  it("the mention's own first, repeats left out, a different one kept", () => {
    expect(
      quotesOf("Quiet and bright", "Free WiFi", "Quiet and bright", "bright"),
    ).toEqual(["Quiet and bright", "Free WiFi"]);
  });

  it("case and spacing do not make a quote different", () => {
    expect(
      quotesOf(
        "Free WiFi and  plenty of seats",
        "free wifi AND plenty",
        "WiFi\tand\n plenty",
        "  Free\u00a0WiFi ",
      ),
    ).toEqual(["Free WiFi and  plenty of seats"]);
  });

  it("accents, punctuation and one more word do make it different", () => {
    const own = "The cafe is open";
    const others = ["The café is open", "The cafe is open late", "is open!"];
    expect(
      quotesOf(own, ...others)
        .slice()
        .sort(),
    ).toEqual([own, ...others].sort());
    expect(quotesOf(own, ...others)[0]).toBe(own);
  });

  it("an attribute quote inside another attribute quote is not repeated", () => {
    expect(
      quotesOf("Own words", "Few outlets, slow wifi", "slow wifi"),
    ).toEqual(["Own words", "Few outlets, slow wifi"]);
  });

  it.each([null, "", " \n "])("own quote %j: the attribute quotes", (own) => {
    expect(quotesOf(own, null, " ", "Free WiFi", "")).toEqual(["Free WiFi"]);
  });

  it("no quote at all: the entry stays, with an empty list", () => {
    expect(quotesOf(null)).toEqual([]);
    expect(quotesOf(" ", null, "", "\t")).toEqual([]);
    const { dated } = timelineOf(timelineSample(), TIMELINE_CAFES.busy);
    expect(dated.find((one) => one.mentionId === 970004)?.quotes).toEqual([]);
  });

  it("markup, right-to-left text and emoji are kept as stored", () => {
    const own = "<script>alert(1)</script> & קפה טוב 👩🏽‍💻";
    expect(quotesOf(own)).toEqual([own]);
  });

  it("the busy cafe's blog keeps its two new quotes", () => {
    const { dated } = timelineOf(timelineSample(), TIMELINE_CAFES.busy);
    const { quotes } = dated.find((one) => one.mentionId === 970008)!;
    expect(quotes[0]).toBe("It’s open from 7 am to 8 pm, with plenty of seats");
    expect(quotes).toHaveLength(3);
    expect(quotes).toContain("Dim lights and a long communal table");
  });

  it.each(SETS)(
    "sweep over the %s: nothing lost, repeated or invented",
    (_name, load) => {
      const data = load();
      const plain = (text: string) =>
        text.replace(/\s+/g, " ").trim().toLowerCase();
      for (const cafe of eligible(data)) {
        const entries = new Map(
          everyEntry(timelineOf(data, cafe.id)).map((one) => [
            one.mentionId,
            one.quotes,
          ]),
        );
        for (const mention of confirmedOf(data, cafe.id)) {
          const quotes = entries.get(mention.id)!.map(plain);
          const stored = [
            mention.evidence,
            ...Object.values(mention.attributes).map((one) => one.evidence),
          ]
            .filter((text) => text !== null && text.trim() !== "")
            .map((text) => plain(text!));
          if (mention.evidence?.trim()) expect(quotes[0]).toBe(stored[0]);
          for (const text of stored) {
            expect(quotes.some((quote) => quote.includes(text))).toBe(true);
          }
          quotes.forEach((quote, n) => {
            expect(stored).toContain(quote);
            const earlier = quotes.slice(0, n);
            expect(earlier.some((one) => one.includes(quote))).toBe(false);
          });
        }
      }
    },
  );
});

describe("criterion 8: the address of the original", () => {
  it.each([
    null,
    "",
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:text/html,x",
    "/r/AskNYC/",
    "https://",
    "https://maps.firecrawl.dev/place/0x0%3A0x1",
    "http://maps.firecrawl.dev/",
    "https://MAPS.Firecrawl.dev/place/1",
  ])("%j gives null", (url) => {
    expect(entryOf({ ...REVIEW, url }).url).toBeNull();
    expect(entryOf({ ...BLOG, url }).url).toBeNull();
  });

  it.each([
    "https://www.google.com/maps/place/?q=place_id:abc",
    "https://blog.example/why-maps.firecrawl.dev",
    "https://maps.firecrawl.dev.blog.example/a",
    "HTTPS://Blog.example/Caf%C3%A9?a=1&b=2#top",
  ])("%s is kept as stored", (url) => {
    expect(entryOf({ ...BLOG, url }).url).toBe(url);
  });

  it.each([
    ["fixture", loadFixture, [697, 698, 699]],
    ["timeline sample", timelineSample, [970011]],
  ] as const)(
    "sweep over the %s: only the Google Maps reviews have none",
    (_name, load, without) => {
      const data = load();
      const stored = new Map(data.documents.map((doc) => [doc.id, doc.url]));
      const all = eligible(data).flatMap((cafe) =>
        everyEntry(timelineOf(data, cafe.id)),
      );
      const missing = all.filter((one) => one.url === null);
      expect(ascending(idsOf(missing))).toEqual(without);
      for (const one of all) {
        if (one.url !== null) expect(one.url).toBe(stored.get(one.documentId));
      }
    },
  );
});

describe("criterion 9: anchors", () => {
  it("mentionAnchor is mention-<id>", () => {
    expect(exported("mentionAnchor")(697)).toBe("mention-697");
  });

  it.each(SETS)("sweep over the %s: from the id, and unique", (_name, load) => {
    const data = load();
    for (const cafe of eligible(data)) {
      const all = everyEntry(timelineOf(data, cafe.id));
      for (const one of all) {
        expect(one.anchor).toBe(`mention-${one.mentionId}`);
      }
      expect(new Set(all.map((one) => one.anchor)).size).toBe(all.length);
    }
  });

  it("an entry does not change when a newer mention is added", () => {
    const data = timelineSample();
    const { busy } = TIMELINE_CAFES;
    const before = everyEntry(timelineOf(data, busy));
    data.documents.push(
      documentRow({ id: 1, published_at: "2026-12-28T00:00:00+00:00" }),
    );
    data.mentions.unshift(mentionRow({ id: 1, document_id: 1, cafe_id: busy }));
    const after = everyEntry(timelineOf(data, busy));
    expect(after[0]!.anchor).toBe("mention-1");
    expect(after.slice(1)).toEqual(before);
  });
});

describe("criterion 10: the order of the input does not matter, and it is not changed", () => {
  /** A repeatable shuffle. */
  function shuffled<T>(rows: readonly T[], seed: number): T[] {
    let state = seed;
    return rows
      .map((row) => {
        state = (state * 48271) % 2147483647;
        return [state, row] as const;
      })
      .sort(([a], [b]) => a - b)
      .map(([, row]) => row);
  }

  it.each(SETS)("the %s, reversed and shuffled", (_name, load) => {
    const data = deepFreeze(load());
    const before = JSON.stringify(data);
    const all = (rows: Dataset) =>
      eligible(data).map((cafe) => cafeTimeline(rows, cafe.id));
    const expected = all(data);
    const orders: Array<<T>(rows: readonly T[]) => T[]> = [
      (rows) => [...rows],
      (rows) => [...rows].reverse(),
      ...[1, 2, 3].map(
        (seed) =>
          <T>(rows: readonly T[]) =>
            shuffled(rows, seed),
      ),
    ];
    for (const order of orders) {
      const mixed = deepFreeze({
        ...data,
        cafes: order(data.cafes),
        mentions: order(data.mentions),
        documents: order(data.documents),
        creators: order(data.creators),
      });
      expect(all(mixed)).toEqual(expected);
    }
    expect(JSON.stringify(data)).toBe(before);
  });
});

describe("criterion 12: client safe, and described", () => {
  it("exports both functions without server-only being replaced", () => {
    expect(exported("cafeTimeline")).toBeTypeOf("function");
    expect(exported("mentionAnchor")).toBeTypeOf("function");
  });

  it("web/README.md has a Mentions timeline section that names the module", () => {
    const section = readWeb("README.md")
      .split(/^#+ /m)
      .find((part) => /^Mentions timeline\b/i.test(part));
    expect(section, "a heading 'Mentions timeline'").toBeDefined();
    expect(section).toContain("src/lib/public/timeline.ts");
  });
});
