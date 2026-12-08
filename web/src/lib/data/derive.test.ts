// @vitest-environment node
//
// Task 104: pure functions over a `Dataset` (acceptance criteria 3, 4 and 5).
//
// Expected from the implementation, in `web/src/lib/data/derive.ts`:
//
//   interface EvidenceRow {
//     mention_id: number; cafe_id: number | null; cafe_name: string | null;
//     attribute: string; value: AttributeValue; quote: string | null;
//     document_id: number; document_url: string | null;
//     document_title: string | null; source_type: string | null;
//     published_at: string | null; creator_name: string | null;
//     account_handle: string | null; sentiment: string | null;
//   }
//   function evidenceRows(dataset: Dataset): EvidenceRow[]
//   type MatchStatus = "matched" | "matched_needs_review" | "unmatched"
//   function matchStatus(mention: Mention): MatchStatus
//   function formatValue(value: AttributeValue): string
//   function mentionsByCafe(dataset: Dataset): Map<number, Mention[]>
//   function documentById(dataset: Dataset): Map<number, SourceDocument>
//
// Real-data cases are built from `fixtures/dataset.json`, the committed
// snapshot of real rows; no table was read for these tests.
import { describe, expect, it } from "vitest";
import {
  attributeKeyCount,
  cafeRow,
  creatorRow,
  deepFreeze,
  documentRow,
  entry,
  loadFixture,
  mentionRow,
} from "../../../tests/helpers/rows";
import {
  documentById,
  evidenceRows,
  formatValue,
  matchStatus,
  mentionsByCafe,
} from "./derive";
import { makeDataset } from "./testing";
import type {
  AttributeValue,
  Cafe,
  Creator,
  Dataset,
  Mention,
  SourceDocument,
} from "./types";

function build(parts: {
  cafes?: Cafe[];
  mentions?: Mention[];
  documents?: SourceDocument[];
  creators?: Creator[];
}): Dataset {
  return makeDataset({
    cafes: parts.cafes ?? [],
    mentions: parts.mentions ?? [],
    documents: parts.documents ?? [],
    creators: parts.creators ?? [],
    matchReviews: [],
  });
}

function rowFor(
  rows: ReturnType<typeof evidenceRows>,
  mentionId: number,
  attribute: string,
) {
  const found = rows.filter(
    (row) => row.mention_id === mentionId && row.attribute === attribute,
  );
  expect(found).toHaveLength(1);
  return found[0]!;
}

const isBlank = (value: string | null | undefined): boolean =>
  value == null || value.trim() === "";

describe("criterion 3: evidenceRows on a synthetic dataset", () => {
  const cafe = cafeRow({ id: 5, name: "CAFE FIVE" });
  const creator = creatorRow({ id: 9, name: "Nine Creator" });
  const doc = documentRow({
    id: 50,
    url: "https://example.test/v/50",
    title: "fifty",
    source_type: "video",
    published_at: "2026-10-01T12:00:00+00:00",
    creator_id: 9,
    account_handle: "ninecreator",
  });
  const threeKeys = {
    wifi: entry("available", "the wifi quote"),
    outlets: entry("few", "the outlets quote"),
    vibe: entry(["cozy", "dim"], "the vibe quote"),
  };

  it("returns 3 rows for one mention holding 3 attribute keys, each with the attribute's own evidence as quote", () => {
    const dataset = build({
      cafes: [cafe],
      documents: [doc],
      creators: [creator],
      mentions: [
        mentionRow({
          id: 500,
          cafe_id: 5,
          document_id: 50,
          attributes: threeKeys,
          evidence: "the mention quote",
          sentiment: "mixed",
        }),
      ],
    });
    const rows = evidenceRows(dataset);
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.attribute).sort()).toEqual([
      "outlets",
      "vibe",
      "wifi",
    ]);
    expect(rowFor(rows, 500, "wifi").quote).toBe("the wifi quote");
    expect(rowFor(rows, 500, "outlets").quote).toBe("the outlets quote");
    expect(rowFor(rows, 500, "vibe").quote).toBe("the vibe quote");
  });

  it("gives every row the document's url and published_at, and the other listed fields", () => {
    const dataset = build({
      cafes: [cafe],
      documents: [doc],
      creators: [creator],
      mentions: [
        mentionRow({
          id: 500,
          cafe_id: 5,
          document_id: 50,
          attributes: threeKeys,
          sentiment: "mixed",
        }),
      ],
    });
    const rows = evidenceRows(dataset);
    for (const row of rows) {
      expect(row.document_url).toBe("https://example.test/v/50");
      expect(row.published_at).toBe("2026-10-01T12:00:00+00:00");
    }
    expect(rowFor(rows, 500, "vibe")).toMatchObject({
      mention_id: 500,
      cafe_id: 5,
      cafe_name: "CAFE FIVE",
      attribute: "vibe",
      value: ["cozy", "dim"],
      quote: "the vibe quote",
      document_id: 50,
      document_url: "https://example.test/v/50",
      document_title: "fifty",
      source_type: "video",
      published_at: "2026-10-01T12:00:00+00:00",
      creator_name: "Nine Creator",
      account_handle: "ninecreator",
      sentiment: "mixed",
    });
  });

  it("sets cafe_name to null when cafe_id is null", () => {
    const dataset = build({
      cafes: [cafe],
      documents: [doc],
      mentions: [
        mentionRow({
          id: 501,
          cafe_id: null,
          document_id: 50,
          attributes: threeKeys,
        }),
      ],
    });
    const rows = evidenceRows(dataset);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.cafe_id).toBeNull();
      expect(row.cafe_name).toBeNull();
    }
  });

  it("falls back to the mention's evidence for an attribute with no evidence", () => {
    const dataset = build({
      cafes: [cafe],
      documents: [doc],
      mentions: [
        mentionRow({
          id: 502,
          cafe_id: 5,
          document_id: 50,
          evidence: "the mention quote",
          attributes: {
            wifi: entry("available", "the wifi quote"),
            outlets: entry("few", null),
          },
        }),
      ],
    });
    const rows = evidenceRows(dataset);
    expect(rowFor(rows, 502, "outlets").quote).toBe("the mention quote");
    expect(rowFor(rows, 502, "wifi").quote).toBe("the wifi quote");
  });

  it.each([
    ["an empty string", ""],
    ["spaces only", "   "],
    ["a newline and a tab", "\n\t"],
  ])(
    "treats %s as no evidence and falls back to the mention's evidence",
    (_label, blank) => {
      const dataset = build({
        documents: [doc],
        mentions: [
          mentionRow({
            id: 503,
            cafe_id: null,
            document_id: 50,
            evidence: "the mention quote",
            attributes: { noise: entry("quiet", blank) },
          }),
        ],
      });
      expect(rowFor(evidenceRows(dataset), 503, "noise").quote).toBe(
        "the mention quote",
      );
    },
  );

  it("still returns the row, with a blank quote, when neither has evidence", () => {
    const dataset = build({
      documents: [doc],
      mentions: [
        mentionRow({
          id: 504,
          cafe_id: null,
          document_id: 50,
          evidence: null,
          attributes: { noise: entry("quiet", null) },
        }),
      ],
    });
    const row = rowFor(evidenceRows(dataset), 504, "noise");
    expect(isBlank(row.quote)).toBe(true);
    expect(row.value).toBe("quiet");
  });

  it("does not change the quote text (no trimming, Unicode kept)", () => {
    const quote = "  café crème ☕️ s’mores​ dip  ";
    const dataset = build({
      documents: [doc],
      mentions: [
        mentionRow({
          id: 505,
          cafe_id: null,
          document_id: 50,
          attributes: { food: entry(["s’mores dip"], quote) },
        }),
      ],
    });
    const row = rowFor(evidenceRows(dataset), 505, "food");
    expect(row.quote).toBe(quote);
    expect(row.value).toEqual(["s’mores dip"]);
  });
});

describe("criterion 3: evidenceRows, shapes seen in the real rows", () => {
  const doc = documentRow({ id: 60 });

  it("returns no rows for a mention whose attributes are {}", () => {
    const dataset = build({
      documents: [doc],
      mentions: [mentionRow({ id: 600, document_id: 60, cafe_id: null })],
    });
    expect(evidenceRows(dataset)).toEqual([]);
  });

  it("returns [] for a dataset with no mentions", () => {
    expect(evidenceRows(build({ cafes: [cafeRow()] }))).toEqual([]);
  });

  it("keeps the value in its own type: string, boolean, number, array", () => {
    const dataset = build({
      documents: [doc],
      mentions: [
        mentionRow({
          id: 601,
          document_id: 60,
          cafe_id: null,
          attributes: {
            closes: entry("24:00", "open till midnight"),
            wifi_password_required: entry(false, "no password"),
            laptop_friendly: entry(true, "bring a laptop"),
            time_limit_minutes: entry(120, "two hours"),
            price: entry(0, "free"),
            seating_types: entry(["couches"], "sofas"),
            what_to_order: entry([], "nothing named"),
          },
        }),
      ],
    });
    const rows = evidenceRows(dataset);
    expect(rows).toHaveLength(7);
    expect(rowFor(rows, 601, "closes").value).toBe("24:00");
    expect(rowFor(rows, 601, "wifi_password_required").value).toBe(false);
    expect(rowFor(rows, 601, "laptop_friendly").value).toBe(true);
    expect(rowFor(rows, 601, "time_limit_minutes").value).toBe(120);
    expect(rowFor(rows, 601, "price").value).toBe(0);
    expect(rowFor(rows, 601, "seating_types").value).toEqual(["couches"]);
    expect(rowFor(rows, 601, "what_to_order").value).toEqual([]);
  });

  it("accepts entries with extra keys (`scope`) and a null or odd locator", () => {
    const dataset = build({
      documents: [doc],
      mentions: [
        mentionRow({
          id: 602,
          document_id: 60,
          cafe_id: null,
          attributes: {
            wifi: entry("available", "wifi here", { scope: "branch" }),
            outlets: { value: "many", evidence: "plugs", locator: null },
            noise: {
              value: "quiet",
              evidence: "calm",
              locator: { found: false, request_key: "abc", section: null },
            },
          },
        }),
      ],
    });
    const rows = evidenceRows(dataset);
    expect(rows).toHaveLength(3);
    expect(rowFor(rows, 602, "wifi").quote).toBe("wifi here");
    expect(rowFor(rows, 602, "outlets").quote).toBe("plugs");
    expect(rowFor(rows, 602, "noise").quote).toBe("calm");
  });

  it("treats attribute names as an open list, including odd and look-alike names", () => {
    const names = [
      "wifi",
      "wifi_password_required",
      "Wifi",
      "wi fi",
      "café_vibe",
      "☕",
      "constructor",
      "toString",
      "length",
    ];
    const attributes = Object.fromEntries(
      names.map((name) => [name, entry("yes", `quote for ${name}`)]),
    );
    const dataset = build({
      documents: [doc],
      mentions: [
        mentionRow({ id: 603, document_id: 60, cafe_id: null, attributes }),
      ],
    });
    const rows = evidenceRows(dataset);
    expect(rows.map((row) => row.attribute).sort()).toEqual([...names].sort());
    for (const name of names) {
      expect(rowFor(rows, 603, name).quote).toBe(`quote for ${name}`);
    }
  });

  it("returns null title, creator and handle when the document has none", () => {
    const dataset = build({
      documents: [
        documentRow({
          id: 61,
          source_type: "reddit",
          title: null,
          creator_id: null,
          account_handle: null,
        }),
      ],
      mentions: [
        mentionRow({
          id: 604,
          document_id: 61,
          cafe_id: null,
          location_hint: null,
          sentiment: null,
          attributes: { wifi: entry("none", "no wifi") },
        }),
      ],
    });
    const row = rowFor(evidenceRows(dataset), 604, "wifi");
    expect(row.document_title).toBeNull();
    expect(row.creator_name).toBeNull();
    expect(row.account_handle).toBeNull();
    expect(row.sentiment).toBeNull();
    expect(row.source_type).toBe("reddit");
  });

  it("returns a null creator_name when the document's creator is not in the dataset", () => {
    const dataset = build({
      documents: [documentRow({ id: 62, creator_id: 999 })],
      creators: [creatorRow({ id: 9 })],
      mentions: [
        mentionRow({
          id: 605,
          document_id: 62,
          cafe_id: null,
          attributes: { wifi: entry("none", "no wifi") },
        }),
      ],
    });
    expect(rowFor(evidenceRows(dataset), 605, "wifi").creator_name).toBeNull();
  });

  it("keeps the row, with a null cafe_name, when cafe_id points at a cafe not in the dataset", () => {
    const dataset = build({
      cafes: [cafeRow({ id: 5 })],
      documents: [doc],
      mentions: [
        mentionRow({
          id: 606,
          document_id: 60,
          cafe_id: 613,
          attributes: { wifi: entry("none", "no wifi") },
        }),
      ],
    });
    const row = rowFor(evidenceRows(dataset), 606, "wifi");
    expect(row.cafe_id).toBe(613);
    expect(row.cafe_name).toBeNull();
  });

  it("keeps the row, with blank document fields, when the document is missing or has no url", () => {
    const dataset = build({
      documents: [documentRow({ id: 63, url: null, published_at: null })],
      mentions: [
        mentionRow({
          id: 607,
          document_id: 63,
          cafe_id: null,
          attributes: { wifi: entry("none", "no wifi") },
        }),
        mentionRow({
          id: 608,
          document_id: 4040,
          cafe_id: null,
          attributes: { wifi: entry("none", "still no wifi") },
        }),
      ],
    });
    const rows = evidenceRows(dataset);
    expect(rows).toHaveLength(2);
    expect(rowFor(rows, 607, "wifi").document_url ?? null).toBeNull();
    expect(rowFor(rows, 607, "wifi").published_at ?? null).toBeNull();
    const orphan = rowFor(rows, 608, "wifi");
    expect(orphan.document_id).toBe(4040);
    expect(orphan.document_url ?? null).toBeNull();
    expect(orphan.quote).toBe("still no wifi");
  });

  it("resolves each mention to its own cafe and document when ids look alike (1, 10, 100)", () => {
    const dataset = build({
      cafes: [
        cafeRow({ id: 1, name: "ONE" }),
        cafeRow({ id: 10, name: "TEN" }),
        cafeRow({ id: 100, name: "HUNDRED" }),
      ],
      documents: [
        documentRow({ id: 1, url: "https://example.test/1" }),
        documentRow({ id: 10, url: "https://example.test/10" }),
        documentRow({ id: 100, url: "https://example.test/100" }),
      ],
      mentions: [1, 10, 100].map((n) =>
        mentionRow({
          id: n,
          cafe_id: n,
          document_id: n,
          attributes: { wifi: entry("available", `quote ${n}`) },
        }),
      ),
    });
    const rows = evidenceRows(dataset);
    expect(rowFor(rows, 1, "wifi")).toMatchObject({
      cafe_name: "ONE",
      document_url: "https://example.test/1",
    });
    expect(rowFor(rows, 10, "wifi")).toMatchObject({
      cafe_name: "TEN",
      document_url: "https://example.test/10",
    });
    expect(rowFor(rows, 100, "wifi")).toMatchObject({
      cafe_name: "HUNDRED",
      document_url: "https://example.test/100",
    });
  });

  it("gives two mentions of the same cafe and attribute one row each", () => {
    const dataset = build({
      cafes: [cafeRow({ id: 5 })],
      documents: [doc],
      mentions: [
        mentionRow({
          id: 610,
          cafe_id: 5,
          document_id: 60,
          attributes: { wifi: entry("available", "has wifi") },
        }),
        mentionRow({
          id: 611,
          cafe_id: 5,
          document_id: 60,
          attributes: { wifi: entry("none", "no wifi") },
        }),
      ],
    });
    const rows = evidenceRows(dataset);
    expect(rows).toHaveLength(2);
    expect(rowFor(rows, 610, "wifi").value).toBe("available");
    expect(rowFor(rows, 611, "wifi").value).toBe("none");
  });

  it("is pure: does not change the dataset and gives the same rows twice", () => {
    const dataset = deepFreeze(loadFixture());
    const before = JSON.stringify(dataset);
    const first = evidenceRows(dataset);
    const second = evidenceRows(dataset);
    expect(second).toEqual(first);
    expect(JSON.stringify(dataset)).toBe(before);
  });
});

describe("criterion 4: evidenceRows on the fixture", () => {
  const fixture = loadFixture();
  const rows = evidenceRows(fixture);

  it("returns exactly the sum over mentions of their attribute key counts", () => {
    const expected = attributeKeyCount(fixture.mentions);
    expect(expected).toBeGreaterThan(0);
    expect(rows).toHaveLength(expected);
  });

  it("gives every row a non-empty document_url", () => {
    const missing = rows.filter((row) => isBlank(row.document_url));
    expect(missing).toEqual([]);
  });

  it("has exactly one row per mention and attribute key, and none for anything else", () => {
    const expected = fixture.mentions
      .flatMap((mention) =>
        Object.keys(mention.attributes).map((key) => `${mention.id}:${key}`),
      )
      .sort();
    const actual = rows
      .map((row) => `${row.mention_id}:${row.attribute}`)
      .sort();
    expect(actual).toEqual(expected);
  });

  it("sweep: every row agrees with the mention, cafe, document and creator it came from", () => {
    const cafes = new Map(fixture.cafes.map((cafe) => [cafe.id, cafe]));
    const docs = new Map(fixture.documents.map((doc) => [doc.id, doc]));
    const creators = new Map(fixture.creators.map((c) => [c.id, c]));
    const mentions = new Map(fixture.mentions.map((m) => [m.id, m]));

    const wrong: string[] = [];
    for (const row of rows) {
      const label = `${row.mention_id}:${row.attribute}`;
      const mention = mentions.get(row.mention_id);
      const attribute = mention?.attributes[row.attribute];
      if (!mention || !attribute) {
        wrong.push(`${label} has no source`);
        continue;
      }
      const doc = docs.get(mention.document_id);
      const cafe =
        mention.cafe_id === null ? undefined : cafes.get(mention.cafe_id);
      const creator =
        doc?.creator_id == null ? undefined : creators.get(doc.creator_id);
      const expected = {
        cafe_id: mention.cafe_id,
        cafe_name: cafe?.name ?? null,
        value: attribute.value,
        quote: isBlank(attribute.evidence)
          ? mention.evidence
          : attribute.evidence,
        document_id: mention.document_id,
        document_url: doc?.url ?? null,
        document_title: doc?.title ?? null,
        source_type: doc?.source_type ?? null,
        published_at: doc?.published_at ?? null,
        creator_name: creator?.name ?? null,
        account_handle: doc?.account_handle ?? null,
        sentiment: mention.sentiment,
      };
      for (const [key, value] of Object.entries(expected)) {
        const actual = (row as unknown as Record<string, unknown>)[key];
        if (JSON.stringify(actual ?? null) !== JSON.stringify(value ?? null)) {
          wrong.push(`${label} ${key}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it("sweep: cafe_name is null exactly when cafe_id is null, and no quote is blank", () => {
    const wrong = rows.filter(
      (row) =>
        (row.cafe_id === null) !== (row.cafe_name === null) ||
        isBlank(row.quote),
    );
    expect(wrong).toEqual([]);
    expect(rows.some((row) => row.cafe_id === null)).toBe(true);
    expect(rows.some((row) => row.cafe_id !== null)).toBe(true);
  });

  it("sweep: on a 5,000 cafe dataset the row count is still the attribute key count", () => {
    const large = makeDataset({ cafeCount: 5000 });
    expect(evidenceRows(large)).toHaveLength(attributeKeyCount(large.mentions));
  });
});

describe("criterion 5: matchStatus", () => {
  it('returns "matched" when cafe_id is set and needs_review is false', () => {
    expect(matchStatus(mentionRow({ cafe_id: 5, needs_review: false }))).toBe(
      "matched",
    );
  });

  it('returns "matched_needs_review" when cafe_id is set and needs_review is true', () => {
    expect(matchStatus(mentionRow({ cafe_id: 5, needs_review: true }))).toBe(
      "matched_needs_review",
    );
  });

  it('returns "unmatched" when cafe_id is null, whatever needs_review says', () => {
    expect(matchStatus(mentionRow({ cafe_id: null, needs_review: true }))).toBe(
      "unmatched",
    );
    expect(
      matchStatus(mentionRow({ cafe_id: null, needs_review: false })),
    ).toBe("unmatched");
  });

  it("counts cafe id 0 as a set cafe_id (only null means unmatched)", () => {
    expect(matchStatus(mentionRow({ cafe_id: 0, needs_review: false }))).toBe(
      "matched",
    );
    expect(matchStatus(mentionRow({ cafe_id: 0, needs_review: true }))).toBe(
      "matched_needs_review",
    );
  });

  it("does not let the score or the candidates decide: a matched mention scored 0 is still matched", () => {
    expect(
      matchStatus(
        mentionRow({
          cafe_id: 5,
          needs_review: false,
          match_score: 0,
          match_candidates: [],
        }),
      ),
    ).toBe("matched");
    expect(
      matchStatus(
        mentionRow({
          cafe_id: null,
          needs_review: false,
          match_score: 100,
          match_candidates: [{ cafe_id: 5, name: "X" }],
        }),
      ),
    ).toBe("unmatched");
    expect(
      matchStatus(
        mentionRow({ cafe_id: 5, needs_review: false, match_score: null }),
      ),
    ).toBe("matched");
  });

  it("sweep: every fixture mention gets the status its cafe_id and needs_review say, and all three occur", () => {
    const fixture = loadFixture();
    const counts = { matched: 0, matched_needs_review: 0, unmatched: 0 };
    const wrong: number[] = [];
    for (const mention of fixture.mentions) {
      const expected =
        mention.cafe_id === null
          ? "unmatched"
          : mention.needs_review
            ? "matched_needs_review"
            : "matched";
      const actual = matchStatus(mention);
      if (actual !== expected) wrong.push(mention.id);
      counts[expected] += 1;
    }
    expect(wrong).toEqual([]);
    expect(counts.matched).toBeGreaterThan(0);
    expect(counts.matched_needs_review).toBeGreaterThan(0);
    expect(counts.unmatched).toBeGreaterThan(0);
  });
});

describe("criterion 5: formatValue", () => {
  it('returns "yes" for true', () => {
    expect(formatValue(true)).toBe("yes");
  });

  it('returns "no" for false', () => {
    expect(formatValue(false)).toBe("no");
  });

  it('returns "24:00" for "24:00"', () => {
    expect(formatValue("24:00")).toBe("24:00");
  });

  it('returns "cozy, dim" for ["cozy","dim"]', () => {
    expect(formatValue(["cozy", "dim"])).toBe("cozy, dim");
  });

  it('returns "45" for 45', () => {
    expect(formatValue(45)).toBe("45");
  });

  it.each([
    [0, "0"],
    [120, "120"],
    [4.5, "4.5"],
    [-1, "-1"],
  ])("formats the number %s as %s", (value, expected) => {
    expect(formatValue(value)).toBe(expected);
  });

  it.each([
    ["07:30"],
    ["early morning, before 10 AM"],
    ["s’mores dip"],
    ["Honey Oat Latte"],
    ["crème brûlée ☕️"],
    ["true"],
    ["false"],
    ["0"],
  ])("returns the plain string %j unchanged", (value) => {
    expect(formatValue(value)).toBe(value);
  });

  it("returns an empty string for an empty string and for an empty array", () => {
    expect(formatValue("")).toBe("");
    expect(formatValue([])).toBe("");
  });

  it("returns a one-item array as the item alone, with no comma", () => {
    expect(formatValue(["couches"])).toBe("couches");
    expect(formatValue(["guava croissant"])).toBe("guava croissant");
  });

  it("joins a longer array in order with a comma and a space", () => {
    expect(formatValue(["sandwich", "s’mores dip", "cannoli"])).toBe(
      "sandwich, s’mores dip, cannoli",
    );
  });

  it("formats numbers and booleans inside an array the same way as on their own", () => {
    expect(formatValue([1, 2])).toBe("1, 2");
    expect(formatValue(["a", 2, true, false])).toBe("a, 2, yes, no");
  });

  it("sweep: every value in the fixture becomes a readable string", () => {
    const fixture = loadFixture();
    const bad: string[] = [];
    let seen = 0;
    for (const mention of fixture.mentions) {
      for (const [key, attribute] of Object.entries(mention.attributes)) {
        seen += 1;
        const value: AttributeValue = attribute.value;
        const text: unknown = formatValue(value);
        const label = `${mention.id}:${key}`;
        if (typeof text !== "string") {
          bad.push(`${label} is not a string`);
          continue;
        }
        if (/\[object|undefined|null|NaN/.test(text)) bad.push(label);
        if (typeof value === "boolean" && text !== (value ? "yes" : "no")) {
          bad.push(`${label} boolean`);
        }
        if (typeof value === "number" && text !== String(value)) {
          bad.push(`${label} number`);
        }
        if (typeof value === "string" && value !== "" && text.trim() === "") {
          bad.push(`${label} lost its text`);
        }
        if (Array.isArray(value)) {
          const items = value.filter((item) => typeof item === "string");
          if (!items.every((item) => text.includes(item))) {
            bad.push(`${label} lost an item`);
          }
          if (text.split(", ").length < value.length) {
            bad.push(`${label} not a comma list`);
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  });
});

describe("spec: mentionsByCafe and documentById lookups", () => {
  it("groups mentions by cafe_id in dataset order and leaves out unmatched ones", () => {
    const dataset = build({
      cafes: [cafeRow({ id: 1 }), cafeRow({ id: 10 }), cafeRow({ id: 3 })],
      documents: [documentRow({ id: 10 })],
      mentions: [
        mentionRow({ id: 1, cafe_id: 10 }),
        mentionRow({ id: 2, cafe_id: null }),
        mentionRow({ id: 3, cafe_id: 1 }),
        mentionRow({ id: 4, cafe_id: 10 }),
      ],
    });
    const byCafe = mentionsByCafe(dataset);
    expect(byCafe.get(10)?.map((mention) => mention.id)).toEqual([1, 4]);
    expect(byCafe.get(1)?.map((mention) => mention.id)).toEqual([3]);
    expect(byCafe.get(3) ?? []).toEqual([]);
    expect(byCafe.get(999) ?? []).toEqual([]);
    const grouped = [...byCafe.values()].flat().map((mention) => mention.id);
    expect(grouped.sort()).toEqual([1, 3, 4]);
  });

  it("sweep: on the fixture every matched mention is under its own cafe, once", () => {
    const fixture = deepFreeze(loadFixture());
    const byCafe = mentionsByCafe(fixture);
    const matched = fixture.mentions.filter((m) => m.cafe_id !== null);
    expect(matched.length).toBeGreaterThan(0);

    let total = 0;
    for (const [cafeId, mentions] of byCafe) {
      total += mentions.length;
      expect(mentions.every((mention) => mention.cafe_id === cafeId)).toBe(
        true,
      );
    }
    expect(total).toBe(matched.length);
    for (const cafe of fixture.cafes) {
      const expected = matched
        .filter((mention) => mention.cafe_id === cafe.id)
        .map((mention) => mention.id);
      expect((byCafe.get(cafe.id) ?? []).map((mention) => mention.id)).toEqual(
        expected,
      );
    }
  });

  it("returns empty lookups for an empty dataset", () => {
    const empty = build({});
    expect([...mentionsByCafe(empty).keys()]).toEqual([]);
    expect([...documentById(empty).keys()]).toEqual([]);
  });

  it("looks a document up by id, and returns undefined for an unknown id", () => {
    const dataset = build({
      documents: [
        documentRow({ id: 1, url: "https://example.test/1" }),
        documentRow({ id: 10, url: "https://example.test/10", title: null }),
      ],
    });
    const byId = documentById(dataset);
    expect(byId.get(1)?.url).toBe("https://example.test/1");
    expect(byId.get(10)).toEqual(dataset.documents[1]);
    expect(byId.get(100)).toBeUndefined();
    expect(byId.size).toBe(2);
  });

  it("sweep: on the fixture every document is found under its id, and every mention's document resolves", () => {
    const fixture = loadFixture();
    const byId = documentById(fixture);
    expect(byId.size).toBe(fixture.documents.length);
    for (const doc of fixture.documents) {
      expect(byId.get(doc.id)).toEqual(doc);
    }
    const unresolved = fixture.mentions.filter(
      (mention) => !byId.has(mention.document_id),
    );
    expect(unresolved).toEqual([]);
  });
});
