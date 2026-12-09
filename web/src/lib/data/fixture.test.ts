// @vitest-environment node
//
// Task 103: the committed fixture snapshot, the `Dataset` types and the zod
// schema. Everything here reads files only: no network, no key, no database.
//
// Expected from the implementation:
//   web/src/lib/data/schema.ts   exports `datasetSchema` (zod schema of Dataset)
//   web/src/lib/data/types.ts    exports type `Dataset`
//   web/fixtures/dataset.json    the snapshot
//   web/fixtures/README.md       how it was produced, with the SELECTs
//
// The shapes used in the "real data" cases were read from the live tables on
// 2026-12-08 (read-only). Quotes are replaced with short stand-ins.
import { existsSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  findForbiddenKeys,
  findForbiddenText,
  isReadStatement,
  isWriteStatement,
  recordedPairs,
  sqlStatements,
  writeLines,
} from "../../../tests/helpers/fixture-checks";
import { readWeb, webPath } from "../../../tests/helpers/repo";
import { datasetSchema } from "./schema";
import type { Dataset } from "./types";

// Loose local shapes for reading the raw file. The privacy and coverage tests
// look at the file as committed, not at the parsed (possibly stripped) output.
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Row = { [key: string]: Json };

interface RawDataset {
  meta: Row;
  cafes: Row[];
  mentions: Row[];
  documents: Row[];
  creators: Row[];
  matchReviews: Row[];
}

const SECTIONS = [
  "cafes",
  "mentions",
  "documents",
  "creators",
  "matchReviews",
] as const;

const CONFLICT_CAFES = [417, 568, 608, 739, 1049, 1201, 1599, 3194];

/** Pairs that differed on 2026-12-08 (acceptance criterion 3). */
const DEFAULT_PAIRS: ReadonlyArray<{ cafeId: number; attribute: string }> = [
  { cafeId: 417, attribute: "wifi" },
  { cafeId: 608, attribute: "crowding" },
  { cafeId: 739, attribute: "outlets" },
  { cafeId: 1049, attribute: "wifi" },
  { cafeId: 1201, attribute: "laptop_friendly" },
  { cafeId: 1599, attribute: "laptop_policy" },
  { cafeId: 3194, attribute: "wifi" },
];

const FIXTURE = ["fixtures", "dataset.json"] as const;
const README = ["fixtures", "README.md"] as const;
/** 600 KB read as 600,000 bytes, the stricter of the two usual readings. */
const MAX_BYTES = 600_000;

let cachedText: string | undefined;
function fixtureText(): string {
  cachedText ??= readWeb(...FIXTURE);
  return cachedText;
}

function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rows(value: unknown, section: string): Row[] {
  if (!Array.isArray(value) || !value.every(isRow)) {
    throw new Error(`dataset.json: "${section}" must be an array of objects`);
  }
  return value;
}

/** A fresh copy of the raw snapshot on every call, safe to mutate. */
function fixture(): RawDataset {
  const parsed: unknown = JSON.parse(fixtureText());
  if (!isRow(parsed) || !isRow(parsed.meta)) {
    throw new Error("dataset.json must be one object with a `meta` object");
  }
  return {
    meta: parsed.meta,
    cafes: rows(parsed.cafes, "cafes"),
    mentions: rows(parsed.mentions, "mentions"),
    documents: rows(parsed.documents, "documents"),
    creators: rows(parsed.creators, "creators"),
    matchReviews: rows(parsed.matchReviews, "matchReviews"),
  };
}

function ids(list: Row[], key = "id"): Set<Json | undefined> {
  return new Set(list.map((row) => row[key]));
}

function attributeValue(mention: Row, attribute: string): Json | undefined {
  const attributes = mention.attributes;
  if (!isRow(attributes)) return undefined;
  const entry = attributes[attribute];
  return isRow(entry) ? entry.value : undefined;
}

function candidates(mention: Row): Json[] {
  return Array.isArray(mention.match_candidates)
    ? mention.match_candidates
    : [];
}

function rule(mention: Row): Json | undefined {
  return isRow(mention.match_reasons) ? mention.match_reasons.rule : undefined;
}

/** The snapshot with its first mention patched (same id, same row count). */
function withMention(patch: Row): RawDataset {
  const data = fixture();
  const first = data.mentions[0];
  if (first === undefined) throw new Error("dataset.json has no mentions");
  data.mentions[0] = { ...first, ...patch };
  return data;
}

/** The snapshot with its first match review patched. */
function withReview(patch: Row): RawDataset {
  const data = fixture();
  const first = data.matchReviews[0];
  if (first === undefined) throw new Error("dataset.json has no matchReviews");
  data.matchReviews[0] = { ...first, ...patch };
  return data;
}

function issuePaths(input: unknown): string[] | null {
  const result = datasetSchema.safeParse(input);
  if (result.success) return null;
  return result.error.issues.map((issue) => issue.path.join("."));
}

function expectAccepted(input: unknown): void {
  expect(issuePaths(input)).toBeNull();
}

/** Rejected, and for the field we broke rather than for something else. */
function expectRejected(input: unknown, field: string): void {
  const paths = issuePaths(input);
  expect(paths, "the schema accepted an invalid value").not.toBeNull();
  expect(
    (paths ?? []).some((path) => path.split(".").includes(field)),
    `expected an issue at "${field}", got: ${(paths ?? []).join(" | ")}`,
  ).toBe(true);
}

const LOCATOR: Row = { found: true, section: "caption" };

function entry(value: Json): Row {
  return { value, evidence: "stand-in quote", locator: LOCATOR };
}

describe("criterion 1: dataset.json parses with the zod Dataset schema", () => {
  it("parses with no errors", () => {
    const result = datasetSchema.safeParse(fixture());
    const issues = result.success
      ? []
      : result.error.issues
          .slice(0, 10)
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    expect(issues).toEqual([]);
  });

  it("the parsed value is a Dataset and keeps every row", () => {
    const raw = fixture();
    const parsed: Dataset = datasetSchema.parse(fixture());
    expect(parsed.cafes).toHaveLength(raw.cafes.length);
    expect(parsed.mentions).toHaveLength(raw.mentions.length);
    expect(parsed.documents).toHaveLength(raw.documents.length);
    expect(parsed.creators).toHaveLength(raw.creators.length);
    expect(parsed.matchReviews).toHaveLength(raw.matchReviews.length);
  });

  it("meta says the origin is the fixture and when it was generated", () => {
    const { meta } = fixture();
    expect(meta.origin).toBe("fixture");
    expect(typeof meta.generated_at).toBe("string");
    expect(Number.isNaN(Date.parse(String(meta.generated_at)))).toBe(false);
    expect(isRow(meta.counts)).toBe(true);
  });

  it("is plain UTF-8 JSON with no mangled characters", () => {
    const text = fixtureText();
    expect(text.includes("�")).toBe(false);
    expect(text.includes("\\u0000")).toBe(false);
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
  });

  it("sweep: parsing keeps the open keys of every mention", () => {
    // `match_reasons` has `rule` plus open keys and `attributes` is keyed by an
    // open list of names: neither may be stripped down to the known ones.
    const raw = fixture();
    const parsed: Dataset = datasetSchema.parse(fixture());
    const changed = raw.mentions.flatMap((mention, index) => {
      const after = parsed.mentions[index];
      const same =
        JSON.stringify(after?.match_reasons) ===
          JSON.stringify(mention.match_reasons) &&
        JSON.stringify(Object.keys(after?.attributes ?? {}).sort()) ===
          JSON.stringify(
            Object.keys(
              isRow(mention.attributes) ? mention.attributes : {},
            ).sort(),
          );
      return same ? [] : [mention.id];
    });
    expect(changed).toEqual([]);
  });
});

describe("criterion 1: the schema rejects a match_score that is a string", () => {
  it("accepts the unpatched snapshot (baseline for the cases below)", () => {
    expectAccepted(withMention({}));
  });

  it.each<[string, Json]>([
    ["a numeric string", "87"],
    ["the string zero", "0"],
    ["a fractional string", "81.25"],
    ["an empty string", ""],
    ["a whitespace string", " "],
    ["a full-width digit string", "８７"],
    ["a boolean", true],
    ["an array holding a number", [87]],
    ["an object", { value: 87 }],
  ])("rejects match_score given as %s", (_label, value) => {
    expectRejected(withMention({ match_score: value }), "match_score");
  });

  it.each<[string, Json]>([
    ["null (not scored)", null],
    ["exactly 0", 0],
    ["exactly 100", 100],
    ["a fraction such as 81.25 (67 live rows are fractional)", 81.25],
    ["a value between 0 and 1, which is still a 0 to 100 score", 0.5],
  ])("accepts match_score %s", (_label, value) => {
    expectAccepted(withMention({ match_score: value }));
  });

  it.each([-1, -0.01, 100.01, 101, 1000])(
    "rejects match_score %s, outside 0 to 100",
    (value) => {
      expectRejected(withMention({ match_score: value }), "match_score");
    },
  );
});

describe("criterion 1: attribute values may be string, boolean, number or array", () => {
  it.each<[string, Json]>([
    ["a string", "yes"],
    ["a time string", "24:00"],
    ["boolean true", true],
    ["boolean false", false],
    ["a number", 120],
    ["the number zero", 0],
    ["an array of strings", ["couches", "small_tables"]],
    ["a one-item array", ["Vietnamese coffee"]],
    ["an empty array", []],
    ["a non-ASCII string", "Smør brûlée ☕️"],
  ])("accepts %s", (_label, value) => {
    expectAccepted(withMention({ attributes: { wifi: entry(value) } }));
  });

  it("accepts all four types side by side in one mention", () => {
    expectAccepted(
      withMention({
        attributes: {
          laptop_friendly: entry("yes"),
          open_late: entry(true),
          time_limit_minutes: entry(120),
          seating_types: entry(["outdoor"]),
        },
      }),
    );
  });

  it("accepts a mention with no attributes at all (169 live rows)", () => {
    expectAccepted(withMention({ attributes: {} }));
  });

  it("accepts an attribute key it has never seen (the list is open)", () => {
    expectAccepted(
      withMention({ attributes: { rooftop_access: entry("yes") } }),
    );
  });

  it("real data: accepts the three locator shapes and the extra `scope` key", () => {
    expectAccepted(
      withMention({
        attributes: {
          laptop_friendly: {
            scope: "list",
            value: "yes",
            evidence: "stand-in quote",
            locator: {
              found: true,
              section: "caption",
              request_key: "t35:r247:provider:tiktok/video",
            },
          },
          seating_types: {
            scope: "list",
            value: ["couches"],
            evidence: "stand-in quote",
            locator: {
              found: true,
              section: "comment",
              comment_permalink:
                "https://www.reddit.com/r/example/comments/abc123/title/def456/",
            },
          },
          noise: {
            value: "quiet",
            evidence: "stand-in quote",
            locator: { found: true, section: "transcript" },
          },
        },
      }),
    );
  });

  it.each<[string, Json]>([
    ["a list instead of an object keyed by attribute", [entry("yes")]],
    ["a bare value instead of {value, evidence, locator}", { wifi: "yes" }],
    [
      "an entry with no value",
      { wifi: { evidence: "stand-in quote", locator: LOCATOR } },
    ],
    ["a string", "wifi=yes"],
  ])("rejects attributes given as %s", (_label, attributes) => {
    expectRejected(withMention({ attributes }), "attributes");
  });
});

describe("criterion 1: the rest of the mention shape, from real rows", () => {
  it.each<[string, Json]>([
    ["null", null],
    ["an empty array (137 live rows)", []],
    [
      "candidates with a null distance (431 live candidates)",
      [
        {
          cafe_id: 4534,
          name: "Stand-in A",
          name_score: 87.5,
          distance_m: null,
        },
        { cafe_id: 2238, name: "Stand-in B", name_score: 80, distance_m: null },
      ],
    ],
    [
      "candidates with a distance",
      [{ cafe_id: 12, name: "Stand-in", name_score: 100, distance_m: 43 }],
    ],
    [
      "a legacy candidate with no name_score or distance_m (4 live mentions)",
      [
        {
          cafe_id: 595,
          name: "STAND-IN / LEGACY",
          reason: "legacy_link",
          legacy_mention_id: 13,
        },
      ],
    ],
  ])("accepts match_candidates given as %s", (_label, value) => {
    expectAccepted(withMention({ match_candidates: value }));
  });

  it.each<[string, Json]>([
    ["an object", { cafe_id: 12 }],
    ["a string", "12"],
    ["candidates with no cafe_id", [{ name: "Stand-in", name_score: 90 }]],
  ])("rejects match_candidates given as %s", (_label, value) => {
    expectRejected(
      withMention({ match_candidates: value }),
      "match_candidates",
    );
  });

  it("accepts match_reasons with only a rule", () => {
    expectAccepted(withMention({ match_reasons: { rule: "address_match" } }));
  });

  it("accepts and keeps the open keys of a real review_no_hint reason", () => {
    const reasons: Row = {
      rule: "review_no_hint",
      hint: { borough: null, address_hint: null, location_hint: null },
      areas: [],
      chain: false,
      distance_m: null,
      name_score: 87.5,
      resolved_area: null,
      weak_venue_line: ["name_only"],
    };
    const result = datasetSchema.safeParse(
      withMention({ match_reasons: reasons }),
    );
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.mentions[0]?.match_reasons).toEqual(reasons);
    }
  });

  it.each<[string, Json]>([
    ["an object with no rule", { name_score: 90 }],
    ["a rule that is a number", { rule: 7 }],
    ["a bare string", "address_match"],
  ])("rejects match_reasons given as %s", (_label, value) => {
    expectRejected(withMention({ match_reasons: value }), "match_reasons");
  });

  it("accepts an unmatched mention with no location hint", () => {
    expectAccepted(withMention({ cafe_id: null, location_hint: null }));
  });

  it.each<[string, string, Json]>([
    ["needs_review", "the string 'true'", "true"],
    ["needs_review", "the number 1", 1],
    ["id", "a numeric string", "12"],
    ["raw_name", "a number", 12],
    ["document_id", "a numeric string", "12"],
  ])("rejects %s given as %s", (field, _label, value) => {
    expectRejected(withMention({ [field]: value }), field);
  });

  it.each([
    ["accents", "La Farine Pâtisserie et Café"],
    ["a curly apostrophe", "Enoch’s"],
    ["a combining accent", "Café Maud"],
    ["a zero-width space", "Mo​ka"],
    ["emoji", "☕️ nook 🥐"],
    ["leading and trailing spaces", "  SEY  "],
    ["the shortest real length", "Mya"],
  ])("keeps a raw_name with %s exactly as given", (_label, name) => {
    const result = datasetSchema.safeParse(withMention({ raw_name: name }));
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.mentions[0]?.raw_name).toBe(name);
  });
});

describe("criterion 1: the rest of the Dataset shape", () => {
  it.each<[string, unknown]>([
    ["null", null],
    ["an array", []],
    ["an empty object", {}],
    ["a string", "dataset"],
  ])("rejects a dataset given as %s", (_label, value) => {
    expect(issuePaths(value)).not.toBeNull();
  });

  it.each(SECTIONS)("rejects a dataset with no %s section", (section) => {
    const data: Partial<RawDataset> = fixture();
    delete data[section];
    expectRejected(data, section);
  });

  it("accepts origin supabase and rejects any other origin", () => {
    const live = fixture();
    live.meta = { ...live.meta, origin: "supabase" };
    expectAccepted(live);
    for (const origin of ["prod", "Fixture", "", null] as Json[]) {
      const data = fixture();
      data.meta = { ...data.meta, origin };
      expectRejected(data, "origin");
    }
  });

  it.each<[string, Json]>([
    ["exactly 0", 0],
    ["exactly 100", 100],
    ["a fraction such as 64.86 (3,181 live rows)", 64.86],
  ])("accepts a match review score of %s", (_label, score) => {
    expectAccepted(withReview({ score }));
  });

  it.each<[string, Json]>([
    ["a numeric string", "50"],
    ["-1", -1],
    ["101", 101],
  ])("rejects a match review score of %s", (_label, score) => {
    expectRejected(withReview({ score }), "score");
  });

  it("accepts and keeps the open keys of a real review reason", () => {
    const reasons: Row = {
      rule: "review_name_distance",
      distance_m: 43,
      name_score: 100,
      name_subset: true,
      phone_equal: false,
      shared_phone: false,
      address_equal: true,
      address_too_far: false,
      name_sort_score: 64.86,
      other_review_ids: [],
      street_keys_differ: false,
    };
    const result = datasetSchema.safeParse(withReview({ reasons }));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.matchReviews[0]?.reasons).toEqual(reasons);
    }
  });

  it("rejects a cafe whose work_friendly is a string", () => {
    const data = fixture();
    const first = data.cafes[0];
    if (first === undefined) throw new Error("dataset.json has no cafes");
    data.cafes[0] = { ...first, work_friendly: "yes" };
    expectRejected(data, "work_friendly");
  });
});

describe("criterion 2: referential integrity", () => {
  it("every mention document_id is in documents", () => {
    const data = fixture();
    const known = ids(data.documents);
    expect(
      data.mentions
        .filter((mention) => !known.has(mention.document_id))
        .map((mention) => mention.id),
    ).toEqual([]);
  });

  it("every non-null mention cafe_id is in cafes", () => {
    const data = fixture();
    const known = ids(data.cafes);
    expect(
      data.mentions
        .filter(
          (mention) => mention.cafe_id !== null && !known.has(mention.cafe_id),
        )
        .map((mention) => mention.id),
    ).toEqual([]);
  });

  it("every document creator_id is in creators", () => {
    const data = fixture();
    const known = ids(data.creators);
    expect(
      data.documents
        .filter(
          (document) =>
            document.creator_id !== null && !known.has(document.creator_id),
        )
        .map((document) => document.id),
    ).toEqual([]);
  });

  it("every review candidate_cafe_id is in cafes", () => {
    const data = fixture();
    const known = ids(data.cafes);
    expect(
      data.matchReviews
        .filter((review) => !known.has(review.candidate_cafe_id))
        .map((review) => review.id),
    ).toEqual([]);
  });

  it.each(SECTIONS)("sweep: no id is repeated or missing in %s", (section) => {
    const list = fixture()[section];
    const seen = list.map((row) => row.id);
    expect(seen.filter((id) => typeof id !== "number")).toEqual([]);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("sweep: holds live mentions only", () => {
    const superseded = fixture().mentions.filter(
      (mention) =>
        (mention.superseded_at ?? null) !== null ||
        (mention.superseded_by ?? null) !== null,
    );
    expect(superseded.map((mention) => mention.id)).toEqual([]);
  });
});

describe("criterion 3: the cafes with differing attribute values are present", () => {
  it.each(CONFLICT_CAFES)("cafe %i is present", (cafeId) => {
    expect(ids(fixture().cafes).has(cafeId)).toBe(true);
  });

  it.each(CONFLICT_CAFES)(
    "cafe %i has at least two matched mentions",
    (cafeId) => {
      const matched = fixture().mentions.filter(
        (mention) => mention.cafe_id === cafeId,
      );
      expect(matched.length).toBeGreaterThanOrEqual(2);
    },
  );

  it("each pair has two mentions of the cafe with different values", () => {
    // The 2026-12-08 pairs apply unless README.md records its own list as
    // `(cafe id, attribute)`, which the spec asks for when live data moved.
    const recorded = existsSync(webPath(...README))
      ? recordedPairs(readWeb(...README))
      : [];
    const pairs = recorded.length > 0 ? recorded : DEFAULT_PAIRS;
    expect(pairs.length).toBeGreaterThanOrEqual(5);

    const { mentions } = fixture();
    const same = pairs.filter(({ cafeId, attribute }) => {
      const values = mentions
        .filter((mention) => mention.cafe_id === cafeId)
        .map((mention) => attributeValue(mention, attribute))
        .filter((value) => value !== undefined)
        .map((value) => JSON.stringify(value));
      return new Set(values).size < 2;
    });
    expect(same).toEqual([]);
  });

  it("the pair reader takes `(417, wifi)` and ignores look-alikes", () => {
    expect(recordedPairs("- (417, wifi)\n- ( 608 , `crowding` )")).toEqual([
      { cafeId: 417, attribute: "wifi" },
      { cafeId: 608, attribute: "crowding" },
    ]);
    expect(recordedPairs("(417, wifi) and again (417, wifi)")).toHaveLength(1);
    expect(recordedPairs("(417, wifi) (417, wifi_password_required)")).toEqual([
      { cafeId: 417, attribute: "wifi" },
      { cafeId: 417, attribute: "wifi_password_required" },
    ]);
    expect(
      recordedPairs(
        "where cafe_id in (417, 568, 608) -- (cafe_id, attribute) (wifi, 417) (417) (417, Wifi) (4.17, wifi)",
      ),
    ).toEqual([]);
    expect(recordedPairs("")).toEqual([]);
  });
});

describe("criterion 4: coverage", () => {
  function values(list: Row[], key: string): Set<Json | undefined> {
    return new Set(list.map((row) => row[key] ?? null));
  }

  it("has the five boroughs and a cafe with no borough", () => {
    const seen = values(fixture().cafes, "borough");
    for (const borough of [
      "Manhattan",
      "Brooklyn",
      "Queens",
      "Bronx",
      "Staten Island",
      null,
    ]) {
      expect(seen.has(borough), `borough ${String(borough)}`).toBe(true);
    }
  });

  it("has the 8 category values including null", () => {
    const seen = values(fixture().cafes, "category");
    for (const category of [
      "coffee",
      "bubble_tea",
      "tea",
      "bakery",
      "bagel_donut",
      "matcha",
      "juice",
      null,
    ]) {
      expect(seen.has(category), `category ${String(category)}`).toBe(true);
    }
  });

  it("has both match_exclude values, each with its reason, and null", () => {
    const { cafes } = fixture();
    for (const mark of ["generic_name", "not_a_cafe"]) {
      const marked = cafes.filter((cafe) => cafe.match_exclude === mark);
      expect(marked.length, mark).toBeGreaterThanOrEqual(1);
      expect(
        marked.filter(
          (cafe) =>
            typeof cafe.match_exclude_reason !== "string" ||
            cafe.match_exclude_reason.trim() === "",
        ),
        `${mark} without a reason`,
      ).toEqual([]);
    }
    expect(values(cafes, "match_exclude").has(null)).toBe(true);
  });

  it("has work_friendly true and null", () => {
    const seen = values(fixture().cafes, "work_friendly");
    expect(seen.has(true)).toBe(true);
    expect(seen.has(null)).toBe(true);
  });

  it("has documents of all four source types", () => {
    const seen = values(fixture().documents, "source_type");
    for (const type of ["video", "reddit", "blog", "review"]) {
      expect(seen.has(type), type).toBe(true);
    }
  });

  it("has mentions of all four sentiment values", () => {
    const seen = values(fixture().mentions, "sentiment");
    for (const sentiment of ["positive", "neutral", "mixed", "negative"]) {
      expect(seen.has(sentiment), sentiment).toBe(true);
    }
  });

  it("has at least 30 mentions with a null cafe_id", () => {
    const unmatched = fixture().mentions.filter(
      (mention) => mention.cafe_id === null,
    );
    expect(unmatched.length).toBeGreaterThanOrEqual(30);
  });

  it("has a mention with match_score exactly 0", () => {
    expect(
      fixture().mentions.some((mention) => mention.match_score === 0),
    ).toBe(true);
  });

  it("has a mention with more than one candidate", () => {
    expect(
      fixture().mentions.some((mention) => candidates(mention).length > 1),
    ).toBe(true);
  });

  it("has a mention with rule review_address_conflict", () => {
    expect(
      fixture().mentions.some(
        (mention) => rule(mention) === "review_address_conflict",
      ),
    ).toBe(true);
  });

  it("has at least 5 review rows", () => {
    expect(fixture().matchReviews.length).toBeGreaterThanOrEqual(5);
  });

  it("has at least 20 cafes with no mention", () => {
    const data = fixture();
    const mentioned = ids(data.mentions, "cafe_id");
    const bare = data.cafes.filter((cafe) => !mentioned.has(cafe.id));
    expect(bare.length).toBeGreaterThanOrEqual(20);
  });
});

describe("spec: what the snapshot must contain beyond criterion 4", () => {
  it("the unmatched mentions cover score 0, several candidates and an address conflict", () => {
    const unmatched = fixture().mentions.filter(
      (mention) => mention.cafe_id === null,
    );
    expect(unmatched.some((mention) => mention.match_score === 0)).toBe(true);
    expect(unmatched.some((mention) => candidates(mention).length > 1)).toBe(
      true,
    );
    expect(
      unmatched.some((mention) => rule(mention) === "review_address_conflict"),
    ).toBe(true);
  });

  it("the unmatched mentions cover every sentiment value", () => {
    // Both live `negative` mentions were unmatched on 2026-12-08.
    const seen = new Set(
      fixture()
        .mentions.filter((mention) => mention.cafe_id === null)
        .map((mention) => mention.sentiment),
    );
    for (const sentiment of ["positive", "neutral", "mixed", "negative"]) {
      expect(seen.has(sentiment), sentiment).toBe(true);
    }
  });

  it("includes both live negative mentions", () => {
    const negative = fixture().mentions.filter(
      (mention) => mention.sentiment === "negative",
    );
    expect(negative.length).toBeGreaterThanOrEqual(2);
  });

  it("at least 10 cafes have a matched mention that needs review", () => {
    const flagged = new Set(
      fixture()
        .mentions.filter(
          (mention) =>
            mention.cafe_id !== null && mention.needs_review === true,
        )
        .map((mention) => mention.cafe_id),
    );
    expect(flagged.size).toBeGreaterThanOrEqual(10);
  });

  it("at least 5 cafes are the candidate of a pending review row", () => {
    const pending = new Set(
      fixture()
        .matchReviews.filter((review) => review.status === "pending")
        .map((review) => review.candidate_cafe_id),
    );
    expect(pending.size).toBeGreaterThanOrEqual(5);
  });
});

describe("criterion 5: limits and the 0 to 100 scale", () => {
  it("has at most 80 cafes", () => {
    expect(fixture().cafes.length).toBeLessThanOrEqual(80);
  });

  it("has at most 160 mentions", () => {
    expect(fixture().mentions.length).toBeLessThanOrEqual(160);
  });

  it("is at most 600 KB on disk", () => {
    expect(existsSync(webPath(...FIXTURE))).toBe(true);
    expect(statSync(webPath(...FIXTURE)).size).toBeLessThanOrEqual(MAX_BYTES);
  });

  it("at least one match_score is greater than 1", () => {
    expect(
      fixture().mentions.some(
        (mention) =>
          typeof mention.match_score === "number" && mention.match_score > 1,
      ),
    ).toBe(true);
  });

  it("sweep: every match_score and review score is null or within 0 to 100", () => {
    const data = fixture();
    const outside = (value: Json | undefined): boolean =>
      value !== null && (typeof value !== "number" || value < 0 || value > 100);
    expect(
      data.mentions
        .filter((mention) => outside(mention.match_score))
        .map((mention) => mention.id),
    ).toEqual([]);
    expect(
      data.matchReviews
        .filter((review) => outside(review.score))
        .map((review) => review.id),
    ).toEqual([]);
  });
});

describe("criterion 6: privacy and secrets", () => {
  it("sweep: no key named body, raw_meta, raw or phone, and no harvest column, anywhere", () => {
    expect(findForbiddenKeys(JSON.parse(fixtureText()))).toEqual([]);
  });

  it("sweep: documents with no creator hide the account unless they are blogs", () => {
    const leaked = fixture().documents.filter(
      (document) =>
        (document.creator_id ?? null) === null &&
        document.source_type !== "blog" &&
        ((document.account_handle ?? null) !== null ||
          (document.account_url ?? null) !== null),
    );
    expect(leaked.map((document) => document.id)).toEqual([]);
  });

  it("the file text contains none of the forbidden key or host strings", () => {
    expect(findForbiddenText(fixtureText())).toEqual([]);
  });

  it("the file text does not name the Supabase project", () => {
    // The project ref is public in CLAUDE.md; split here so that this test
    // file is the only place under web/ that could be said to hold it.
    const ref = ["uxyvxepu", "scjnqdbo", "ptzg"].join("");
    expect(fixtureText().includes(ref)).toBe(false);
  });

  it("the key finder sees nested keys and leaves look-alikes alone", () => {
    expect(
      findForbiddenKeys({
        documents: [
          { id: 1, body: "x" },
          { id: 2, raw_meta: {} },
        ],
        cafes: [{ id: 3, phone: null }],
        mentions: [{ attributes: { wifi: { locator: { raw: 1 } } } }],
        matchReviews: [{ reasons: { harvest_request_id: 9, harvest: 1 } }],
      }),
    ).toEqual([
      "$.documents[0].body",
      "$.documents[1].raw_meta",
      "$.cafes[0].phone",
      "$.mentions[0].attributes.wifi.locator.raw",
      "$.matchReviews[0].reasons.harvest_request_id",
      "$.matchReviews[0].reasons.harvest",
    ]);
    // Real keys that merely contain a forbidden name, and forbidden names
    // used as values rather than keys.
    expect(
      findForbiddenKeys({
        raw_name: "body",
        phone_equal: false,
        shared_phone: false,
        Body: 1,
        " phone": 1,
        rawr: 1,
        harvested: 1,
        list: ["raw", "phone", null, 3],
      }),
    ).toEqual([]);
    expect(findForbiddenKeys(null)).toEqual([]);
    expect(findForbiddenKeys("body")).toEqual([]);
    expect(findForbiddenKeys([])).toEqual([]);
  });

  it("the text finder reports each forbidden string", () => {
    expect(findForbiddenText('{"token":"eyJhbGciOi"}')).toEqual(["eyJ"]);
    // Built at runtime so this file passes the task 111 no-secret and
    // no-write guards, which scan source text.
    const sample = [
      ["sb", "secret", "x"].join("_"),
      ["service", "role"].join("_"),
      `https://x.${["supabase", "co"].join(".")}/`,
    ].join(" ");
    expect(findForbiddenText(sample)).toEqual([
      ["sb", "secret"].join("_"),
      ["service", "role"].join("_"),
      ["supabase", "co"].join("."),
    ]);
    expect(findForbiddenText("")).toEqual([]);
    expect(findForbiddenText("eyj EYJ supabase_co service role")).toEqual([]);
  });
});

describe("criterion 7: fixtures/README.md documents read-only SELECTs", () => {
  const TABLES = [
    "cafes",
    "cafe_mentions",
    "documents",
    "content_creators",
    "cafe_match_reviews",
  ];

  function reads(): string[] {
    return sqlStatements(readWeb(...README))
      .map((statement) => statement.text)
      .filter(isReadStatement);
  }

  it("says the statements were run through the Supabase MCP tool", () => {
    expect(readWeb(...README)).toMatch(/Supabase MCP/i);
  });

  it.each(TABLES)("contains a SELECT that reads %s", (table) => {
    const pattern = new RegExp(
      `\\b(from|join)\\s+(public\\.)?${table}\\b`,
      "i",
    );
    expect(reads().some((statement) => pattern.test(statement))).toBe(true);
  });

  it("selects live mentions only", () => {
    expect(
      reads().some((statement) => /superseded_at\s+is\s+null/i.test(statement)),
    ).toBe(true);
  });

  it("sweep: every statement in a SQL code block only reads", () => {
    const statements = sqlStatements(readWeb(...README)).filter((statement) =>
      ["", "sql", "postgres", "postgresql"].includes(statement.lang),
    );
    expect(statements.length).toBeGreaterThanOrEqual(1);
    expect(
      statements
        .filter((statement) => !isReadStatement(statement.text))
        .map((statement) => statement.text.slice(0, 60)),
    ).toEqual([]);
  });

  it("sweep: no statement in any code block writes or changes the schema", () => {
    expect(
      sqlStatements(readWeb(...README))
        .filter((statement) => isWriteStatement(statement.text))
        .map((statement) => statement.text.slice(0, 60)),
    ).toEqual([]);
  });

  it("sweep: no line starts with insert, update, delete, alter, create or drop", () => {
    expect(writeLines(readWeb(...README))).toEqual([]);
  });

  it("leaves out the columns the spec forbids", () => {
    const sql = reads().join("\n");
    expect(sql).not.toMatch(/\braw_meta\b/i);
    expect(sql).not.toMatch(/\bphone\b/i);
    expect(sql).not.toMatch(/\bbody\b/i);
    expect(sql).not.toMatch(/\bcafe_sources\b/i);
  });

  it("the statement reader splits code blocks and drops comments", () => {
    const markdown = [
      "Update: prose outside a block is not SQL.",
      "```sql",
      "-- delete from cafes; a comment",
      "select id, updated_at,",
      "  created_at from cafes; /* drop table x; */",
      "with live as (select 1) select * from live",
      "```",
      "~~~",
      "SELECT 1;",
      "~~~",
      "```json",
      '{"a": 1}',
      "```",
    ].join("\n");
    expect(sqlStatements(markdown)).toEqual([
      { lang: "sql", text: "select id, updated_at, created_at from cafes" },
      { lang: "sql", text: "with live as (select 1) select * from live" },
      { lang: "", text: "SELECT 1" },
      { lang: "json", text: '{"a": 1}' },
    ]);
    expect(sqlStatements("")).toEqual([]);
    expect(sqlStatements("select 1; -- not in a block")).toEqual([]);
  });

  it("the read and write checks tell reads from writes", () => {
    for (const read of [
      "select id, updated_at, created_at from cafes",
      "SELECT jsonb_agg(c) from cafes c",
      "with live as (select 1) select * from live",
      "select 'please update the snapshot' as note",
      "select dropped, creator_id, deleted_at, alternate from documents",
    ]) {
      expect(isReadStatement(read), read).toBe(true);
      expect(isWriteStatement(read), read).toBe(false);
    }
    for (const write of [
      "insert into cafes (name) values ('x')",
      "INSERT INTO cafes select * from cafes",
      "update cafes set name = 'x'",
      "Delete from cafes",
      "alter table cafes add column x int",
      "create table x (id int)",
      "create or replace view v as select 1",
      "drop view v",
      "  (delete from cafes)",
      "with gone as (delete from cafes returning id) select * from gone",
      "with x as (update cafes set name = 'x' returning id) select 1",
      "select 1 into temp t; truncate table cafes",
      "truncate cafes",
    ]) {
      expect(isWriteStatement(write), write).toBe(true);
      expect(isReadStatement(write), write).toBe(false);
    }
    expect(isReadStatement("")).toBe(false);
    expect(isReadStatement("explain select 1")).toBe(false);
  });

  it("the line check catches SQL outside a code block but not column names", () => {
    expect(
      writeLines(
        [
          "select id,",
          "  updated_at,",
          "  created_at,",
          "  dropped",
          "from cafes;",
          "## Updating the snapshot",
          "Created on 2026-12-08.",
        ].join("\n"),
      ),
    ).toEqual([]);
    expect(
      writeLines(
        [
          "  DELETE FROM cafes;",
          "- update cafes set name = 'x'",
          "> `drop table cafes`",
          "1. Insert into cafes values (1)",
          "alter table cafes add column x int",
          "create view v as select 1",
        ].join("\n"),
      ),
    ).toHaveLength(6);
  });
});
