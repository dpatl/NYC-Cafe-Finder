// @vitest-environment node
//
// Task 172: the public cafe profile (attributes each backed by a quote and a
// source link), acceptance criteria 1 to 7.
//
// Surface assumed (spec): `web/src/lib/public/profile.ts` exports
// `publicCafeProfile(data: PublicDataset, id)`, returning null or
// `{ id, name, address, borough, category, website, workFriendly, attributes }`.
// It is imported by path at run time so the type-check passes before the file
// exists. Where the spec leaves a choice open these tests do not decide it:
// - the field naming each attribute's key (`key` or `attribute` both accepted);
// - the shape of the attribute's value (`formatValue` text, one or many);
// - whether the creator is in `sourceName` or `creator`;
// - the order of two quotes with the same date, and duplicate quote texts;
// - whether a blank attribute evidence falls back to the mention's own
//   evidence (the owner page's `evidenceRows` does): "empty evidence" cases
//   below blank BOTH, so either reading passes;
// - whether zero-width-only text counts as empty (not tested).
//
// Real data: the committed fixture projected with `toPublicDataset` (47
// cafes, 40 matched mentions of which 18 need review, 88 attribute entries,
// match-excluded cafes 37, 45, 49, 268) and read-only selects on live
// `cafes`, `cafe_mentions`, `documents` on 2026-12-09: 266 matched live
// mentions, 140 with needs_review; 529 attribute entries over 19 keys (string,
// boolean, number and array values); 0 blank evidence, 0 unsafe or null
// document URLs, 0 undated documents; at most 3 confirmed quotes per cafe and
// attribute; 90 eligible cafes with a confirmed quote; evidence 17 to 192
// characters, 144 entries non-ASCII (curly quotes, em dash, accents); 12
// source kinds (blog, reddit, google_maps review, tiktok and instagram video).
// `liveShapedDataset()` rebuilds that shape with made-up text; no row copied.
// Live data has no blank evidence or unsafe URL, so those cases are synthetic.
//
// Writes: none (a pure function). "Same load twice" becomes: the same input
// gives the same output and the input is not changed; "half-written" does not
// apply.
//
// This file is under web/src, which the no-write and no-secret guards scan.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import { webPath } from "../../../tests/helpers/repo";
import { WORK_ATTRIBUTES } from "../cafes/detail";
import type { AttributeValue } from "../data/types";
import {
  toPublicDataset,
  type PublicCafe,
  type PublicCreator,
  type PublicDataset,
  type PublicDocument,
  type PublicMention,
} from "./data";

vi.mock("server-only", () => ({}));

interface Quote {
  text: string;
  sourceUrl: string | null;
  sourceType: string | null;
  sourceName?: string | null;
  creator?: string | null;
  publishedAt: string | null;
}

interface ProfileAttribute {
  key?: string;
  attribute?: string;
  label: string;
  quotes: Quote[];
  [other: string]: unknown;
}

interface Profile {
  id: number;
  name: string;
  address: string | null;
  borough: string | null;
  category: string | null;
  website: string | null;
  workFriendly: unknown;
  attributes: ProfileAttribute[];
}

type ProfileFn = (data: PublicDataset, id: number) => Profile | null;

let publicCafeProfile: ProfileFn;

beforeAll(async () => {
  const file = webPath("src", "lib", "public", "profile.ts");
  const mod = (await import(/* @vite-ignore */ file)) as Record<
    string,
    unknown
  >;
  if (typeof mod.publicCafeProfile !== "function") {
    throw new Error(
      "Expected web/src/lib/public/profile.ts to export a function publicCafeProfile",
    );
  }
  publicCafeProfile = mod.publicCafeProfile as ProfileFn;
});

// ---------------------------------------------------------------- builders

const keyOf = (a: ProfileAttribute): string | undefined => a.key ?? a.attribute;
const keys = (p: Profile | null): Array<string | undefined> =>
  (p?.attributes ?? []).map(keyOf);
const attr = (p: Profile | null, key: string) =>
  p?.attributes.find((a) => keyOf(a) === key);
const texts = (a: ProfileAttribute | undefined) =>
  (a?.quotes ?? []).map((q) => q.text);

function cafe(overrides: Partial<PublicCafe> = {}): PublicCafe {
  return {
    id: 1,
    name: "Test Cafe",
    category: "coffee",
    work_friendly: true,
    match_exclude: null,
    address: "1 TEST STREET",
    borough: "Manhattan",
    zipcode: "10001",
    website: "https://cafe.example/",
    latitude: 40.72,
    longitude: -73.99,
    ...overrides,
  };
}

function doc(overrides: Partial<PublicDocument> = {}): PublicDocument {
  return {
    id: 10,
    source_type: "video",
    source_name: "tiktok",
    url: "https://example.com/a",
    creator_id: 100,
    title: "a test video",
    published_at: "2026-11-26T21:14:16+00:00",
    account_handle: null,
    account_url: null,
    ...overrides,
  };
}

function creator(overrides: Partial<PublicCreator> = {}): PublicCreator {
  return {
    id: 100,
    name: "Test Creator",
    tiktok_handle: "testcreator",
    instagram_handle: null,
    youtube_handle: null,
    ...overrides,
  };
}

type Entries = Record<string, [AttributeValue, string | null]>;

function mention(
  attributes: Entries,
  overrides: Partial<PublicMention> = {},
): PublicMention {
  return {
    id: 1000,
    document_id: 10,
    cafe_id: 1,
    attributes: Object.fromEntries(
      Object.entries(attributes).map(([k, [value, evidence]]) => [
        k,
        { value, evidence, locator: { found: true, section: "post" } },
      ]),
    ),
    sentiment: "positive",
    evidence: null,
    needs_review: false,
    ...overrides,
  };
}

function data(parts: Partial<PublicDataset> = {}): PublicDataset {
  return {
    cafes: [cafe()],
    mentions: [],
    documents: [doc()],
    creators: [creator()],
    ...parts,
  };
}

/** Every key at any depth of `value`. */
function deepKeys(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) for (const v of value) deepKeys(v, out);
  else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      deepKeys(v, out);
    }
  }
  return out;
}

const time = (iso: string | null) =>
  iso === null ? Number.NEGATIVE_INFINITY : Date.parse(iso);

// ------------------------------------------------------------- criterion 1

describe("criterion 1: an attribute with evidence and a document URL gets one quote", () => {
  it('wifi with evidence "fast wifi" and https://example.com/a gives one quote', () => {
    const p = publicCafeProfile(
      data({ mentions: [mention({ wifi: ["fast", "fast wifi"] })] }),
      1,
    );
    expect(p).not.toBeNull();
    const wifi = attr(p, "wifi");
    expect(wifi).toBeDefined();
    expect(wifi!.quotes).toHaveLength(1);
    expect(wifi!.quotes[0]).toMatchObject({
      text: "fast wifi",
      sourceUrl: "https://example.com/a",
    });
  });

  it("the quote carries source type, published date and the creator or source name", () => {
    const p = publicCafeProfile(
      data({ mentions: [mention({ wifi: ["fast", "fast wifi"] })] }),
      1,
    );
    const quote = attr(p, "wifi")!.quotes[0]!;
    expect(quote.sourceType).toBe("video");
    expect(quote.publishedAt).toBe("2026-11-26T21:14:16+00:00");
    const names = [quote.sourceName, quote.creator];
    expect(names.some((n) => n === "Test Creator" || n === "tiktok")).toBe(
      true,
    );
  });

  it("the attribute label comes from attributeLabel", () => {
    const p = publicCafeProfile(
      data({
        mentions: [
          mention({
            wifi: ["fast", "fast wifi"],
            time_limit_minutes: [90, "90 minute limit on weekends"],
          }),
        ],
      }),
      1,
    );
    expect(attr(p, "wifi")!.label).toBe("Wifi");
    expect(attr(p, "time_limit_minutes")!.label).toBe("Time limit minutes");
  });

  it("returns the cafe's public fields, with the website through safeSourceUrl", () => {
    const p = publicCafeProfile(
      data({
        cafes: [
          cafe({
            id: 7,
            name: "Caffè Ünïcode ☕",
            address: "2 OTHER AVE",
            borough: "Brooklyn",
            category: "bakery",
            website: "https://caffe.example/menu",
            work_friendly: true,
          }),
        ],
      }),
      7,
    );
    expect(p).toMatchObject({
      id: 7,
      name: "Caffè Ünïcode ☕",
      address: "2 OTHER AVE",
      borough: "Brooklyn",
      category: "bakery",
      website: "https://caffe.example/menu",
      workFriendly: true,
    });
  });

  it.each([
    ["javascript:alert(1)"],
    ["JavaScript:alert(1)"],
    ["ftp://cafe.example/"],
    ["cafe.example"],
    [" https://cafe.example/"],
    [""],
  ])("an unsafe website %j becomes null", (website) => {
    const p = publicCafeProfile(data({ cafes: [cafe({ website })] }), 1);
    expect(p).not.toBeNull();
    expect(p!.website).toBeNull();
  });

  it("a cafe with no quotes still has a profile, with no attributes", () => {
    const p = publicCafeProfile(data(), 1);
    expect(p).not.toBeNull();
    expect(p!.attributes).toEqual([]);
  });

  it("uses the attribute's own evidence over the mention's general evidence", () => {
    const p = publicCafeProfile(
      data({
        mentions: [
          mention(
            { wifi: ["fast", "fast wifi"] },
            { evidence: "loved the croissants" },
          ),
        ],
      }),
      1,
    );
    expect(texts(attr(p, "wifi"))).toEqual(["fast wifi"]);
  });

  it("keeps non-ASCII evidence as stored (curly quotes, accents, emoji, combining marks)", () => {
    const text = "“wifi’s fast” — café vibe ☕ and Café seats";
    const p = publicCafeProfile(
      data({ mentions: [mention({ wifi: ["fast", text] })] }),
      1,
    );
    expect(texts(attr(p, "wifi"))).toEqual([text]);
  });

  it("uses only mentions of this cafe", () => {
    const p = publicCafeProfile(
      data({
        cafes: [cafe({ id: 1 }), cafe({ id: 2, name: "Other" })],
        mentions: [
          mention({ wifi: ["fast", "fast wifi"] }, { id: 1, cafe_id: 1 }),
          mention({ wifi: ["slow", "slow wifi"] }, { id: 2, cafe_id: 2 }),
          mention({ noise: ["loud", "very loud"] }, { id: 3, cafe_id: 2 }),
        ],
      }),
      1,
    );
    expect(keys(p)).toEqual(["wifi"]);
    expect(texts(attr(p, "wifi"))).toEqual(["fast wifi"]);
  });

  it("lists WORK_ATTRIBUTES first in their order, then other keys alphabetically", () => {
    const p = publicCafeProfile(
      data({
        mentions: [
          mention({
            vibe: [["cozy"], "cozy little spot"],
            noise: ["quiet", "pretty quiet inside"],
            wifi_speed: ["fast", "wifi speed is great"],
            best_times: ["morning", "go in the morning"],
            wifi: ["fast", "fast wifi"],
            laptop_friendly: ["yes", "laptops everywhere"],
          }),
        ],
      }),
      1,
    );
    const work = WORK_ATTRIBUTES.filter((k) =>
      ["laptop_friendly", "wifi", "noise"].includes(k),
    );
    const others = ["best_times", "vibe", "wifi_speed"];
    expect(keys(p)).toEqual([...work, ...others]);
  });

  it('keys are matched exactly: "WiFi" is its own attribute, not "wifi"', () => {
    const p = publicCafeProfile(
      data({
        mentions: [
          mention({
            wifi: ["fast", "fast wifi"],
            WiFi: ["ok", "mixed-case key"],
          }),
        ],
      }),
      1,
    );
    expect(texts(attr(p, "wifi"))).toEqual(["fast wifi"]);
    expect(texts(attr(p, "WiFi"))).toEqual(["mixed-case key"]);
    expect(keys(p)[0]).toBe("wifi");
  });

  it("only includes attributes that are WORK_ATTRIBUTES or appear in mentions (no empty work rows)", () => {
    const p = publicCafeProfile(
      data({ mentions: [mention({ vibe: [["cozy"], "cozy little spot"] })] }),
      1,
    );
    expect(keys(p)).toEqual(["vibe"]);
  });

  it("is pure: frozen input, and the same input gives the same output", () => {
    const input = deepFreeze(
      data({ mentions: [mention({ wifi: ["fast", "fast wifi"] })] }),
    );
    const first = publicCafeProfile(input, 1);
    const second = publicCafeProfile(input, 1);
    expect(second).toEqual(first);
  });
});

// ------------------------------------------------------------- criterion 2

describe("criterion 2: no quote without text and a safe source URL", () => {
  it.each([
    ["empty string", ""],
    ["null", null],
    ["spaces", "   "],
    ["tabs and newlines", "\t\n \r\n"],
    ["non-breaking space", " "],
  ])("an attribute whose only evidence is %s is absent", (_name, evidence) => {
    const p = publicCafeProfile(
      data({
        mentions: [
          mention(
            { wifi: ["fast", evidence], noise: ["quiet", "pretty quiet"] },
            { evidence },
          ),
        ],
      }),
      1,
    );
    expect(keys(p)).toEqual(["noise"]);
  });

  it.each([
    ["javascript:alert(1)"],
    ["JAVASCRIPT:alert(1)"],
    ["  javascript:alert(1)"],
    ["data:text/html,hi"],
    ["ftp://example.com/a"],
    ["//example.com/a"],
    ["/relative/path"],
    ["example.com/a"],
    ["https://"],
    [""],
  ])("an attribute whose only document URL is %j is absent", (url) => {
    const p = publicCafeProfile(
      data({
        documents: [doc({ id: 10, url }), doc({ id: 11 })],
        mentions: [
          mention({ wifi: ["fast", "fast wifi"] }, { id: 1, document_id: 10 }),
          mention(
            { noise: ["quiet", "pretty quiet"] },
            { id: 2, document_id: 11 },
          ),
        ],
      }),
      1,
    );
    expect(keys(p)).toEqual(["noise"]);
  });

  it("an attribute whose document URL is null is absent", () => {
    const p = publicCafeProfile(
      data({
        documents: [doc({ url: null })],
        mentions: [mention({ wifi: ["fast", "fast wifi"] })],
      }),
      1,
    );
    expect(keys(p)).toEqual([]);
  });

  it("an attribute whose document is missing from the dataset is absent", () => {
    const p = publicCafeProfile(
      data({
        mentions: [
          mention({ wifi: ["fast", "fast wifi"] }, { document_id: 999 }),
        ],
      }),
      1,
    );
    expect(keys(p)).toEqual([]);
  });

  it("an unbacked mention is dropped but a backed one for the same attribute is kept", () => {
    const p = publicCafeProfile(
      data({
        documents: [
          doc({ id: 10, url: "javascript:alert(1)" }),
          doc({ id: 11, url: "https://example.com/b" }),
        ],
        mentions: [
          mention(
            { wifi: ["fast", "bad link quote"] },
            { id: 1, document_id: 10 },
          ),
          mention({ wifi: ["fast", ""] }, { id: 2, document_id: 11 }),
          mention({ wifi: ["fast", "good quote"] }, { id: 3, document_id: 11 }),
        ],
      }),
      1,
    );
    const wifi = attr(p, "wifi");
    expect(texts(wifi)).toEqual(["good quote"]);
    expect(wifi!.quotes[0]!.sourceUrl).toBe("https://example.com/b");
  });

  it("an http (not https) URL is safe and kept unchanged, any letter case", () => {
    const p = publicCafeProfile(
      data({
        documents: [doc({ url: "HTTP://Example.com/A?x=1" })],
        mentions: [mention({ wifi: ["fast", "fast wifi"] })],
      }),
      1,
    );
    expect(attr(p, "wifi")!.quotes[0]!.sourceUrl).toBe(
      "HTTP://Example.com/A?x=1",
    );
  });
});

// ------------------------------------------------------------- criterion 3

describe("criterion 3: needs_review mentions are never quoted", () => {
  it("an attribute backed only by a needs_review mention is absent", () => {
    const p = publicCafeProfile(
      data({
        mentions: [
          mention({ wifi: ["fast", "fast wifi"] }, { needs_review: true }),
        ],
      }),
      1,
    );
    expect(keys(p)).toEqual([]);
  });

  it("with one confirmed and one needs_review mention, only the confirmed quote appears", () => {
    const p = publicCafeProfile(
      data({
        mentions: [
          mention(
            {
              wifi: ["fast", "unconfirmed quote"],
              noise: ["loud", "loud room"],
            },
            { id: 1, needs_review: true },
          ),
          mention({ wifi: ["fast", "confirmed quote"] }, { id: 2 }),
        ],
      }),
      1,
    );
    expect(keys(p)).toEqual(["wifi"]);
    expect(texts(attr(p, "wifi"))).toEqual(["confirmed quote"]);
  });

  it("no needs_review evidence text appears anywhere in the profile", () => {
    const secret = "UNCONFIRMED-ONLY-TEXT";
    const p = publicCafeProfile(
      data({
        mentions: [
          mention(
            { wifi: ["fast", secret] },
            { id: 1, needs_review: true, evidence: secret },
          ),
          mention({ wifi: ["fast", "fast wifi"] }, { id: 2 }),
        ],
      }),
      1,
    );
    expect(JSON.stringify(p)).not.toContain(secret);
  });
});

// ------------------------------------------------------------- criterion 4

describe("criterion 4: unknown and ineligible ids return null", () => {
  it("an unknown id returns null", () => {
    expect(publicCafeProfile(data(), 2)).toBeNull();
  });

  it.each([[0], [-1], [1.5], [Number.NaN], [Number.POSITIVE_INFINITY]])(
    "a non-id %s returns null",
    (id) => {
      expect(publicCafeProfile(data(), id)).toBeNull();
    },
  );

  it("an empty dataset returns null", () => {
    expect(
      publicCafeProfile(
        { cafes: [], mentions: [], documents: [], creators: [] },
        1,
      ),
    ).toBeNull();
  });

  it.each([["generic_name"], ["not_a_cafe"]])(
    "a cafe with match_exclude %s returns null, even with backed quotes",
    (reason) => {
      const p = publicCafeProfile(
        data({
          cafes: [cafe({ match_exclude: reason, work_friendly: true })],
          mentions: [mention({ wifi: ["fast", "fast wifi"] })],
        }),
        1,
      );
      expect(p).toBeNull();
    },
  );

  it("every match-excluded fixture cafe returns null", () => {
    const projected = toPublicDataset(loadFixture());
    const excluded = projected.cafes.filter((c) => c.match_exclude !== null);
    expect(excluded.map((c) => c.id).sort((a, b) => a - b)).toEqual([
      37, 45, 49, 268,
    ]);
    for (const c of excluded) {
      expect(publicCafeProfile(projected, c.id)).toBeNull();
    }
  });
});

// ------------------------------------------------------------- criterion 5

describe("criterion 5: at most 3 quotes per attribute, newest first, undated last", () => {
  const dates = [
    "2025-03-01T00:00:00+00:00",
    null,
    "2026-11-01T00:00:00+00:00",
    "2024-01-15T12:00:00+00:00",
    "2026-06-30T23:59:59+00:00",
  ];

  function fiveQuotes(): PublicDataset {
    return data({
      documents: dates.map((published_at, i) =>
        doc({ id: 20 + i, url: `https://example.com/${i}`, published_at }),
      ),
      mentions: dates.map((_, i) =>
        mention(
          { wifi: ["fast", `quote ${i}`] },
          { id: 50 + i, document_id: 20 + i },
        ),
      ),
    });
  }

  it("5 quotes give the 3 newest, newest first", () => {
    const wifi = attr(publicCafeProfile(fiveQuotes(), 1), "wifi");
    expect(texts(wifi)).toEqual(["quote 2", "quote 4", "quote 0"]);
    expect(wifi!.quotes.map((q) => q.publishedAt)).toEqual([
      "2026-11-01T00:00:00+00:00",
      "2026-06-30T23:59:59+00:00",
      "2025-03-01T00:00:00+00:00",
    ]);
  });

  it("undated quotes come after dated ones", () => {
    const input = data({
      documents: [
        doc({ id: 20, url: "https://example.com/0", published_at: null }),
        doc({
          id: 21,
          url: "https://example.com/1",
          published_at: "2020-01-01T00:00:00+00:00",
        }),
      ],
      mentions: [
        mention({ wifi: ["fast", "undated"] }, { id: 1, document_id: 20 }),
        mention({ wifi: ["fast", "old"] }, { id: 2, document_id: 21 }),
      ],
    });
    expect(texts(attr(publicCafeProfile(input, 1), "wifi"))).toEqual([
      "old",
      "undated",
    ]);
  });

  it("with fewer than 3 dated quotes, undated ones fill the remaining places", () => {
    const input = data({
      documents: [
        doc({ id: 20, url: "https://example.com/0", published_at: null }),
        doc({ id: 21, url: "https://example.com/1", published_at: null }),
        doc({
          id: 22,
          url: "https://example.com/2",
          published_at: "2026-01-01T00:00:00+00:00",
        }),
      ],
      mentions: [20, 21, 22].map((d, i) =>
        mention({ wifi: ["fast", `q${d}`] }, { id: i + 1, document_id: d }),
      ),
    });
    const got = texts(attr(publicCafeProfile(input, 1), "wifi"));
    expect(got).toHaveLength(3);
    expect(got[0]).toBe("q22");
    expect(new Set(got.slice(1))).toEqual(new Set(["q20", "q21"]));
  });

  it("dates are compared as instants, not as text, across UTC offsets", () => {
    // 05:00+05:00 is 00:00Z; 01:00+00:00 is 01:00Z, which is newer.
    const input = data({
      documents: [
        doc({
          id: 20,
          url: "https://example.com/0",
          published_at: "2026-01-01T05:00:00+05:00",
        }),
        doc({
          id: 21,
          url: "https://example.com/1",
          published_at: "2026-01-01T01:00:00+00:00",
        }),
      ],
      mentions: [
        mention({ wifi: ["fast", "earlier"] }, { id: 1, document_id: 20 }),
        mention({ wifi: ["fast", "later"] }, { id: 2, document_id: 21 }),
      ],
    });
    expect(texts(attr(publicCafeProfile(input, 1), "wifi"))).toEqual([
      "later",
      "earlier",
    ]);
  });

  it("exactly 3 quotes are all kept; the limit is per attribute", () => {
    const input = data({
      documents: [0, 1, 2, 3].map((i) =>
        doc({
          id: 20 + i,
          url: `https://example.com/${i}`,
          published_at: `2026-0${i + 1}-01T00:00:00+00:00`,
        }),
      ),
      mentions: [0, 1, 2, 3].map((i) =>
        mention(
          { wifi: ["fast", `wifi ${i}`], noise: ["quiet", `noise ${i}`] },
          { id: 1 + i, document_id: 20 + i },
        ),
      ),
    });
    const p = publicCafeProfile(input, 1);
    expect(texts(attr(p, "wifi"))).toEqual(["wifi 3", "wifi 2", "wifi 1"]);
    expect(texts(attr(p, "noise"))).toEqual(["noise 3", "noise 2", "noise 1"]);

    const three = data({
      documents: input.documents.slice(0, 3),
      mentions: input.mentions.slice(0, 3),
    });
    expect(texts(attr(publicCafeProfile(three, 1), "wifi"))).toHaveLength(3);
  });

  it("needs_review and unbacked quotes do not use up the 3 places", () => {
    const input = data({
      documents: [0, 1, 2, 3, 4].map((i) =>
        doc({
          id: 20 + i,
          url: i === 4 ? "javascript:void(0)" : `https://example.com/${i}`,
          published_at: `2026-0${i + 1}-01T00:00:00+00:00`,
        }),
      ),
      mentions: [
        mention({ wifi: ["fast", "a"] }, { id: 1, document_id: 20 }),
        mention({ wifi: ["fast", "b"] }, { id: 2, document_id: 21 }),
        mention({ wifi: ["fast", "c"] }, { id: 3, document_id: 22 }),
        mention(
          { wifi: ["fast", "review"] },
          { id: 4, document_id: 23, needs_review: true },
        ),
        mention({ wifi: ["fast", "unsafe"] }, { id: 5, document_id: 24 }),
      ],
    });
    expect(texts(attr(publicCafeProfile(input, 1), "wifi"))).toEqual([
      "c",
      "b",
      "a",
    ]);
  });
});

// ------------------------------------------------------------- criterion 6

describe("criterion 6: every attribute on the projected fixture is backed", () => {
  const projected = () => toPublicDataset(loadFixture());

  it("every attribute of every non-null fixture profile has 1 to 3 quotes, each with text and a safe sourceUrl", () => {
    const input = deepFreeze(projected());
    for (const c of input.cafes) {
      const p = publicCafeProfile(input, c.id);
      if (p === null) continue;
      for (const a of p.attributes) {
        expect(a.quotes.length, `${c.id}:${keyOf(a)}`).toBeGreaterThanOrEqual(
          1,
        );
        expect(a.quotes.length, `${c.id}:${keyOf(a)}`).toBeLessThanOrEqual(3);
        for (const q of a.quotes) {
          expect(q.text.trim()).not.toBe("");
          expect(q.sourceUrl).toMatch(/^https?:\/\/\S/i);
        }
      }
    }
  });

  it("at least one fixture cafe has at least one attribute", () => {
    const input = projected();
    const withAttributes = input.cafes
      .map((c) => publicCafeProfile(input, c.id))
      .filter((p) => p !== null && p.attributes.length > 0);
    expect(withAttributes.length).toBeGreaterThan(0);
  });

  it("every eligible fixture cafe has a profile and every excluded one has none", () => {
    const input = projected();
    for (const c of input.cafes) {
      const p = publicCafeProfile(input, c.id);
      if (c.match_exclude === null) expect(p?.id).toBe(c.id);
      else expect(p).toBeNull();
    }
  });

  it("every fixture quote is the evidence of a confirmed mention of that cafe with that attribute", () => {
    const input = projected();
    for (const c of input.cafes) {
      const p = publicCafeProfile(input, c.id);
      if (p === null) continue;
      for (const a of p.attributes) {
        const allowed = input.mentions
          .filter((m) => m.cafe_id === c.id && !m.needs_review)
          .flatMap((m) => {
            const e = m.attributes[keyOf(a) ?? ""];
            return e === undefined ? [] : [e.evidence, m.evidence];
          });
        for (const q of a.quotes) expect(allowed).toContain(q.text);
      }
    }
  });

  it("fixture cafe 608 (3 confirmed laptop_friendly mentions) shows them newest first", () => {
    const input = projected();
    const p = publicCafeProfile(input, 608);
    const quotes = attr(p, "laptop_friendly")?.quotes ?? [];
    expect(quotes).toHaveLength(3);
    const times = quotes.map((q) => time(q.publishedAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });
});

// ------------------------------------------------------------- criterion 7

describe("criterion 7: no private keys in the profile", () => {
  const forbidden = ["match_score", "phone", "conflicts"];

  it("a profile built from rows carrying private keys has none of them at any depth", () => {
    const leaky = data({
      cafes: [
        {
          ...cafe(),
          phone: "5550100",
          match_score: 99,
          conflicts: [],
        } as PublicCafe,
      ],
      mentions: [
        {
          ...mention({ wifi: ["fast", "fast wifi"] }),
          match_score: 47.06,
          conflicts: ["x"],
        } as PublicMention,
      ],
      documents: [{ ...doc(), phone: "5550101" } as PublicDocument],
    });
    const p = publicCafeProfile(leaky, 1);
    expect(p).not.toBeNull();
    const found = deepKeys(p);
    for (const key of forbidden) expect(found).not.toContain(key);
  });

  it("no fixture profile has a forbidden key at any depth", () => {
    const input = toPublicDataset(loadFixture());
    for (const c of input.cafes) {
      const found = deepKeys(publicCafeProfile(input, c.id));
      for (const key of forbidden) expect(found).not.toContain(key);
    }
  });
});

// -------------------------------------------------------------------- sweep

/**
 * A dataset shaped like the live tables on 2026-12-09: about 90 cafes with
 * confirmed quotes, roughly half the mentions needing review, up to 5 mentions
 * per cafe and attribute, plus injected bad rows (blank evidence, unsafe and
 * null URLs, missing documents, undated documents, excluded cafes, mentions of
 * unknown cafes). Text is made up and deterministic.
 */
function liveShapedDataset(): PublicDataset {
  const attributeKeys = [
    "laptop_friendly",
    "wifi",
    "outlets",
    "seating",
    "noise",
    "laptop_policy",
    "time_limit_minutes",
    "bathroom",
    "best_times",
    "closes",
    "crowding",
    "food",
    "open_late",
    "opens",
    "price",
    "seating_types",
    "vibe",
    "what_to_order",
    "wifi_password_required",
  ];
  const valueFor = (k: string, i: number): AttributeValue =>
    k === "time_limit_minutes"
      ? 60 + i
      : k === "open_late" || k === "wifi_password_required"
        ? i % 2 === 0
        : k === "vibe" || k === "seating_types" || k === "what_to_order"
          ? ["cozy", "bright"]
          : "some";
  const badUrls = [
    "javascript:alert(1)",
    "data:text/html,x",
    "",
    "ftp://x.example/",
  ];
  const sources: Array<[string, string]> = [
    ["video", "tiktok"],
    ["video", "instagram"],
    ["reddit", "reddit"],
    ["blog", "example blog"],
    ["review", "google_maps"],
  ];

  const cafes: PublicCafe[] = [];
  const documents: PublicDocument[] = [];
  const mentions: PublicMention[] = [];
  let seed = 7;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let d = 1; d <= 170; d++) {
    const [source_type, source_name] = sources[d % sources.length]!;
    documents.push({
      id: d,
      source_type,
      source_name,
      url:
        d % 23 === 0
          ? badUrls[d % badUrls.length]!
          : d % 41 === 0
            ? null
            : `https://source.example/${d}`,
      creator_id: d % 3 === 0 ? 100 : null,
      title: `document ${d}`,
      published_at:
        d % 17 === 0
          ? null
          : new Date(Date.UTC(2024, 0, 1) + d * 86_400_000 * 3).toISOString(),
      account_handle: null,
      account_url: null,
    });
  }
  let mentionId = 1;
  for (let c = 1; c <= 120; c++) {
    cafes.push(
      cafe({
        id: c,
        name: c % 9 === 0 ? `Caffè ${c}` : `Cafe ${c}`,
        match_exclude:
          c % 15 === 0 ? (c % 2 === 0 ? "generic_name" : "not_a_cafe") : null,
        work_friendly: c % 4 === 0 ? true : null,
        website:
          c % 11 === 0
            ? "javascript:alert(1)"
            : c % 5 === 0
              ? null
              : `https://cafe${c}.example/`,
      }),
    );
    const count = rand(6);
    for (let m = 0; m < count; m++) {
      const entries: Entries = {};
      const n = 1 + rand(3);
      for (let k = 0; k < n; k++) {
        const key = attributeKeys[rand(attributeKeys.length)]!;
        const blank = rand(20) === 0;
        entries[key] = [
          valueFor(key, k),
          blank
            ? (["", "  ", null][rand(3)] ?? null)
            : `“${key}” note ${mentionId}-${k} — café`,
        ];
      }
      const blankMention = rand(4) === 0;
      mentions.push(
        mention(entries, {
          id: mentionId++,
          cafe_id: c,
          document_id: rand(25) === 0 ? 9999 : 1 + rand(170),
          needs_review: rand(2) === 0,
          evidence: blankMention ? null : `general note ${mentionId}`,
        }),
      );
    }
  }
  // Mentions of a cafe id that does not exist.
  mentions.push(
    mention({ wifi: ["fast", "orphan"] }, { id: mentionId++, cafe_id: 5000 }),
  );
  return { cafes, mentions, documents, creators: [creator()] };
}

describe("sweep: over a live-shaped dataset, nothing unbacked, unconfirmed or ineligible is shown", () => {
  it("every profile obeys criteria 2 to 5 and 7 at once", () => {
    const input = deepFreeze(liveShapedDataset());
    const docs = new Map(input.documents.map((d) => [d.id, d]));
    const unconfirmed = new Set(
      input.mentions
        .filter((m) => m.needs_review)
        .flatMap((m) => Object.values(m.attributes).map((e) => e.evidence))
        .filter((t): t is string => t !== null && t.trim() !== ""),
    );
    let shown = 0;
    let quotes = 0;

    for (const c of input.cafes) {
      const p = publicCafeProfile(input, c.id);
      if (c.match_exclude !== null) {
        expect(p, `cafe ${c.id}`).toBeNull();
        continue;
      }
      expect(p?.id).toBe(c.id);
      if (p === null) continue;
      shown++;
      expect(p.website === null || /^https?:\/\//i.test(p.website)).toBe(true);
      const found = deepKeys(p);
      for (const key of ["match_score", "phone", "conflicts"])
        expect(found).not.toContain(key);

      const seen = p.attributes.map(keyOf);
      expect(new Set(seen).size, `cafe ${c.id} duplicate keys`).toBe(
        seen.length,
      );
      const work = seen.filter((k) => WORK_ATTRIBUTES.includes(k ?? ""));
      const rest = seen.filter((k) => !WORK_ATTRIBUTES.includes(k ?? ""));
      expect(seen).toEqual([...work, ...rest]);
      expect(work).toEqual(WORK_ATTRIBUTES.filter((k) => work.includes(k)));
      expect(rest).toEqual([...rest].sort());

      for (const a of p.attributes) {
        expect(a.quotes.length).toBeGreaterThanOrEqual(1);
        expect(a.quotes.length).toBeLessThanOrEqual(3);
        const times = a.quotes.map((q) => time(q.publishedAt));
        expect([...times].sort((x, y) => y - x)).toEqual(times);
        for (const q of a.quotes) {
          quotes++;
          expect(q.text.trim()).not.toBe("");
          expect(q.sourceUrl).toMatch(/^https:\/\/source\.example\/\d+$/);
          // Texts are unique per mention, so this also proves no
          // needs_review mention and no other cafe was quoted.
          expect(
            unconfirmed.has(q.text),
            `cafe ${c.id} quoted review text`,
          ).toBe(false);
          expect(
            input.mentions.some((m) => {
              if (m.cafe_id !== c.id || m.needs_review) return false;
              const e = m.attributes[keyOf(a) ?? ""];
              return (
                e !== undefined &&
                (e.evidence === q.text || m.evidence === q.text)
              );
            }),
            `cafe ${c.id} quote not from a confirmed mention`,
          ).toBe(true);
        }
        // How many confirmed, backed quotes exist: the profile shows
        // min(3, that many), so nothing backed is silently dropped.
        const backed = input.mentions.filter((m) => {
          if (m.cafe_id !== c.id || m.needs_review) return false;
          const e = m.attributes[keyOf(a) ?? ""];
          if (e === undefined) return false;
          const url = docs.get(m.document_id)?.url ?? null;
          return (
            url !== null &&
            /^https?:\/\//i.test(url) &&
            URL.canParse(url) &&
            !(
              (e.evidence ?? "").trim() === "" &&
              (m.evidence ?? "").trim() === ""
            )
          );
        });
        expect(a.quotes.length).toBe(Math.min(3, backed.length));
      }
    }
    // The sweep must actually exercise something.
    expect(shown).toBeGreaterThan(80);
    expect(quotes).toBeGreaterThan(100);
  });

  it("an attribute is shown exactly when it has a confirmed, backed mention (both directions)", () => {
    const input = liveShapedDataset();
    const docs = new Map(input.documents.map((d) => [d.id, d]));
    for (const c of input.cafes) {
      if (c.match_exclude !== null) continue;
      const expected = new Set<string>();
      for (const m of input.mentions) {
        if (m.cafe_id !== c.id || m.needs_review) continue;
        const url = docs.get(m.document_id)?.url ?? null;
        if (url === null || !/^https?:\/\//i.test(url) || !URL.canParse(url))
          continue;
        for (const [k, e] of Object.entries(m.attributes)) {
          const blankEntry = (e.evidence ?? "").trim() === "";
          const blankMention = (m.evidence ?? "").trim() === "";
          // Ambiguous case (entry blank, mention not): left to the implementer.
          if (blankEntry && !blankMention) continue;
          if (!blankEntry) expected.add(k);
        }
      }
      const got = new Set(keys(publicCafeProfile(input, c.id)));
      for (const k of expected)
        expect(got.has(k), `cafe ${c.id} ${k}`).toBe(true);
      for (const k of got) {
        const anyBacked = input.mentions.some((m) => {
          if (m.cafe_id !== c.id || m.needs_review) return false;
          const e = m.attributes[k ?? ""];
          const url = docs.get(m.document_id)?.url ?? null;
          return (
            e !== undefined &&
            url !== null &&
            /^https?:\/\//i.test(url) &&
            URL.canParse(url) &&
            ((e.evidence ?? "").trim() !== "" ||
              (m.evidence ?? "").trim() !== "")
          );
        });
        expect(anyBacked, `cafe ${c.id} ${k} shown without backing`).toBe(true);
      }
    }
  });
});
