// @vitest-environment node
//
// Task 157: acceptance tests for the pure "evidence by source" grouping and
// the URL parser for the evidence view choice.
//
// Expected from the implementation, in `web/src/lib/cafes/by-source.ts`:
//   export interface SourceCard { document_id; document_title; document_url;
//     source_type; author; published_at; quotes: QuoteGroup[] }
//   export interface QuoteGroup { quote: string | null; sentiments: string[];
//     supports: { mention_id; attribute; value }[] }
//   export function evidenceBySource(rows: readonly EvidenceRow[]): SourceCard[]
//   export type EvidenceView = "attribute" | "source"
//   export function parseEvidenceView(value): EvidenceView
//
// What these tests rely on, and nothing more:
// - One card per distinct document_id; newest published_at first, undated
//   last, ties by document_id ascending.
// - Quotes grouped by text after trim and collapsing whitespace runs; otherwise
//   exact (case, punctuation, curly vs straight apostrophe, accents all count).
//   Blank or null quotes form one `quote: null` group. Groups in first-seen
//   order; supports in input row order.
// - Every input row is in exactly one supports entry.
// - The input is not changed.
//
// Real data: the fixture is a snapshot of real rows. A read-only sample of the
// live `cafe_mentions`, `documents` and `content_creators` (2026-12-09, 969
// live evidence rows) found curly apostrophes (202 rows), em/en dashes, curly
// double quotes and accented letters in quotes, no blank or oddly spaced
// quotes, no undated documents, and 3 documents with neither creator name nor
// account handle. The adversarial cases below mirror those shapes; the text
// is made up.
import { describe, expect, it } from "vitest";
import { allEvidence } from "../../../tests/helpers/cafe-detail";
import {
  creatorRow,
  deepFreeze,
  documentRow,
  entry,
  loadFixture,
  mentionRow,
} from "../../../tests/helpers/rows";
import { evidenceRows, type EvidenceRow } from "../data/derive";
import { makeDataset } from "../data/testing";
import {
  evidenceBySource,
  parseEvidenceView,
  type EvidenceView,
  type QuoteGroup,
  type SourceCard,
} from "./by-source";
import { cafeDetail } from "./detail";

/** An evidence row as `evidenceRows` builds it; pass only what a test needs. */
function ev(overrides: Partial<EvidenceRow> = {}): EvidenceRow {
  return {
    mention_id: 1000,
    cafe_id: 1,
    cafe_name: "TEST CAFE",
    attribute: "wifi",
    value: "available",
    quote: "a made-up quote",
    document_id: 10,
    document_url: "https://example.test/doc/10",
    document_title: "a test document",
    source_type: "blog",
    published_at: "2026-11-26T21:14:16+00:00",
    creator_name: null,
    account_handle: "test.handle",
    sentiment: "positive",
    ...overrides,
  };
}

function normalise(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

function pairKey(mentionId: number, attribute: string): string {
  return `${mentionId}\u0000${attribute}`;
}

/** Sorted (mention_id, attribute) keys, duplicates kept: a multiset. */
function inputPairs(rows: readonly EvidenceRow[]): string[] {
  return rows.map((row) => pairKey(row.mention_id, row.attribute)).sort();
}

function outputPairs(cards: readonly SourceCard[]): string[] {
  return cards
    .flatMap((card) => card.quotes)
    .flatMap((group) => group.supports)
    .map((support) => pairKey(support.mention_id, support.attribute))
    .sort();
}

function cardOf(cards: readonly SourceCard[], documentId: number): SourceCard {
  const card = cards.find((each) => each.document_id === documentId);
  if (card === undefined) throw new Error(`no card for document ${documentId}`);
  return card;
}

function groupStarting(card: SourceCard, start: string): QuoteGroup {
  const groups = card.quotes.filter(
    (group) => group.quote !== null && group.quote.startsWith(start),
  );
  expect(groups).toHaveLength(1);
  return groups[0] as QuoteGroup;
}

function attributesOf(group: QuoteGroup): string[] {
  return group.supports.map((support) => support.attribute);
}

function time(value: string | null): number | null {
  return value === null ? null : Date.parse(value);
}

/** Card order the spec fixes: newest first, undated last, ties by id. */
function expectSpecOrder(cards: readonly SourceCard[]): void {
  for (let i = 1; i < cards.length; i += 1) {
    const prev = cards[i - 1] as SourceCard;
    const next = cards[i] as SourceCard;
    const a = time(prev.published_at);
    const b = time(next.published_at);
    if (a === null) {
      expect(b, `dated card ${next.document_id} after undated`).toBeNull();
      expect(prev.document_id).toBeLessThan(next.document_id);
    } else if (b !== null) {
      expect(a).toBeGreaterThanOrEqual(b);
      if (a === b) expect(prev.document_id).toBeLessThan(next.document_id);
    }
  }
}

const fixture = loadFixture();
const fixtureRows = evidenceRows(fixture);

function fixtureCafeRows(cafeId: number): EvidenceRow[] {
  return evidenceRows({
    ...fixture,
    mentions: fixture.mentions.filter((mention) => mention.cafe_id === cafeId),
  });
}

describe("criterion 1: fixture cafe 739 gives exactly cards 202 and 203", () => {
  it("returns two cards, document 202 then 203 (202 is newer)", () => {
    const cards = evidenceBySource(fixtureCafeRows(739));
    expect(cards.map((card) => card.document_id)).toEqual([202, 203]);
  });

  it("gives the same two cards from the rows cafeDetail(dataset, 739) holds", () => {
    const detail = cafeDetail(fixture, 739);
    if (detail === null) throw new Error("cafeDetail(fixture, 739) was null");
    const cards = evidenceBySource(allEvidence(detail));
    expect(cards.map((card) => card.document_id)).toEqual([202, 203]);
    expect(cards.map((card) => card.quotes.length)).toEqual([4, 2]);
  });

  it("copies the document fields onto each card", () => {
    const cards = evidenceBySource(fixtureCafeRows(739));
    const doc202 = fixture.documents.find((doc) => doc.id === 202);
    const card = cardOf(cards, 202);
    expect(card.document_title).toBe(doc202?.title);
    expect(card.document_url).toBe(doc202?.url);
    expect(card.source_type).toBe("blog");
    expect(card.published_at).toBe(doc202?.published_at);
    // No creator on these blog documents, so the account handle is the author.
    expect(card.author).toBe("theworkingline.com");
  });
});

describe("criterion 2: fixture cafe 739 quote groups", () => {
  const cards = evidenceBySource(fixtureCafeRows(739));

  it("card 202 has 4 quote groups and card 203 has 2", () => {
    expect(cardOf(cards, 202).quotes).toHaveLength(4);
    expect(cardOf(cards, 203).quotes).toHaveLength(2);
  });

  it('the "since Felix Roasting closes at 5 pm" group carries opens, closes, open_late in that order', () => {
    const group = groupStarting(
      cardOf(cards, 202),
      "since Felix Roasting closes at 5 pm",
    );
    expect(attributesOf(group)).toEqual(["opens", "closes", "open_late"]);
    expect(group.supports.map((support) => support.value)).toEqual([
      "08:00",
      "17:00",
      false,
    ]);
    expect(group.sentiments).toEqual(["positive"]);
  });

  it('card 203\'s group starting "There’s free WiFi" (curly apostrophe) carries wifi and outlets', () => {
    const group = groupStarting(cardOf(cards, 203), "There’s free WiFi");
    expect(attributesOf(group)).toEqual(["wifi", "outlets"]);
    // The straight apostrophe is a different text and must not match.
    expect(
      cardOf(cards, 203).quotes.some((each) =>
        each.quote?.startsWith("There's free WiFi"),
      ),
    ).toBe(false);
  });

  it("each support carries the row's mention_id, attribute and value", () => {
    const group = groupStarting(cardOf(cards, 203), "There’s free WiFi");
    expect(group.supports).toEqual([
      { mention_id: 508, attribute: "wifi", value: "available" },
      { mention_id: 508, attribute: "outlets", value: "few" },
    ]);
  });
});

describe("criterion 3: sweep over every fixture cafe with evidence", () => {
  const cafeIds = [
    ...new Set(
      fixtureRows
        .map((row) => row.cafe_id)
        .filter((id): id is number => id !== null),
    ),
  ];

  it("the fixture has cafes with evidence to sweep", () => {
    expect(cafeIds.length).toBeGreaterThanOrEqual(5);
  });

  it("cards equal distinct document_ids, and (mention_id, attribute) pairs are kept exactly", () => {
    for (const cafeId of cafeIds) {
      const rows = fixtureRows.filter((row) => row.cafe_id === cafeId);
      const cards = evidenceBySource(rows);
      const docIds = new Set(rows.map((row) => row.document_id));
      expect(cards, `cafe ${cafeId}`).toHaveLength(docIds.size);
      expect(new Set(cards.map((card) => card.document_id))).toEqual(docIds);
      expect(outputPairs(cards), `cafe ${cafeId}`).toEqual(inputPairs(rows));
    }
  });

  it("every support sits on the card of its row's document, under its row's quote", () => {
    for (const cafeId of cafeIds) {
      const rows = fixtureRows.filter((row) => row.cafe_id === cafeId);
      const byPair = new Map(
        rows.map((row) => [pairKey(row.mention_id, row.attribute), row]),
      );
      for (const card of evidenceBySource(rows)) {
        const quotes = card.quotes.map((group) =>
          group.quote === null ? null : normalise(group.quote),
        );
        expect(
          new Set(quotes).size,
          `cafe ${cafeId} doc ${card.document_id}`,
        ).toBe(quotes.length);
        for (const group of card.quotes) {
          for (const support of group.supports) {
            const row = byPair.get(
              pairKey(support.mention_id, support.attribute),
            );
            expect(row).toBeDefined();
            expect(row?.document_id).toBe(card.document_id);
            expect(support.value).toEqual(row?.value);
            const rowQuote =
              row?.quote == null || row.quote.trim() === ""
                ? null
                : normalise(row.quote);
            expect(group.quote === null ? null : normalise(group.quote)).toBe(
              rowQuote,
            );
          }
        }
      }
    }
  });

  it("cards are in spec order for every cafe", () => {
    for (const cafeId of cafeIds) {
      expectSpecOrder(
        evidenceBySource(fixtureRows.filter((row) => row.cafe_id === cafeId)),
      );
    }
  });

  it("over all fixture rows at once (matched and unmatched), nothing is dropped or doubled", () => {
    const cards = evidenceBySource(fixtureRows);
    expect(cards).toHaveLength(
      new Set(fixtureRows.map((row) => row.document_id)).size,
    );
    expect(outputPairs(cards)).toEqual(inputPairs(fixtureRows));
    expectSpecOrder(cards);
  });

  it("no group has an empty supports list", () => {
    for (const card of evidenceBySource(fixtureRows)) {
      expect(card.quotes.length).toBeGreaterThan(0);
      for (const group of card.quotes) {
        expect(group.supports.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("criterion 4: quote grouping after trim and whitespace collapse", () => {
  it('"Good  wifi " and "Good wifi" form one group; "good wifi" is separate', () => {
    const rows = [
      ev({ mention_id: 1, attribute: "wifi", quote: "Good  wifi " }),
      ev({ mention_id: 1, attribute: "outlets", quote: "Good wifi" }),
      ev({ mention_id: 1, attribute: "noise", quote: "good wifi" }),
    ];
    const [card] = evidenceBySource(rows);
    expect(card?.quotes).toHaveLength(2);
    const first = card?.quotes[0] as QuoteGroup;
    expect(normalise(first.quote ?? "")).toBe("Good wifi");
    expect(attributesOf(first)).toEqual(["wifi", "outlets"]);
    expect(card?.quotes[1]?.quote).toBe("good wifi");
    expect(attributesOf(card?.quotes[1] as QuoteGroup)).toEqual(["noise"]);
  });

  it('a null quote and a "   " quote form one quote: null group', () => {
    const rows = [
      ev({ mention_id: 1, attribute: "wifi", quote: null }),
      ev({ mention_id: 1, attribute: "outlets", quote: "   " }),
    ];
    const [card] = evidenceBySource(rows);
    expect(card?.quotes).toHaveLength(1);
    expect(card?.quotes[0]?.quote).toBeNull();
    expect(attributesOf(card?.quotes[0] as QuoteGroup)).toEqual([
      "wifi",
      "outlets",
    ]);
  });

  it("an empty string, tabs and newlines also count as no quote", () => {
    const rows = [
      ev({ mention_id: 1, attribute: "a", quote: "" }),
      ev({ mention_id: 1, attribute: "b", quote: "\t\n " }),
      ev({ mention_id: 1, attribute: "c", quote: null }),
    ];
    const [card] = evidenceBySource(rows);
    expect(card?.quotes).toHaveLength(1);
    expect(card?.quotes[0]?.quote).toBeNull();
  });

  it("tabs, newlines and leading space collapse like spaces", () => {
    const rows = [
      ev({ mention_id: 1, attribute: "a", quote: "Good wifi" }),
      ev({ mention_id: 1, attribute: "b", quote: "\n Good\t\twifi\n" }),
    ];
    const [card] = evidenceBySource(rows);
    expect(card?.quotes).toHaveLength(1);
    expect(attributesOf(card?.quotes[0] as QuoteGroup)).toEqual(["a", "b"]);
  });

  it("a quote that is a prefix of another stays its own group", () => {
    const rows = [
      ev({ mention_id: 1, attribute: "a", quote: "Good wifi" }),
      ev({ mention_id: 1, attribute: "b", quote: "Good wifi and outlets" }),
      ev({ mention_id: 1, attribute: "c", quote: "Good wifi." }),
    ];
    const [card] = evidenceBySource(rows);
    expect(card?.quotes.map((group) => group.quote)).toEqual([
      "Good wifi",
      "Good wifi and outlets",
      "Good wifi.",
    ]);
  });

  it("curly and straight apostrophes, and dashes, are different text", () => {
    const rows = [
      ev({ mention_id: 1, attribute: "a", quote: "There’s wifi" }),
      ev({ mention_id: 1, attribute: "b", quote: "There's wifi" }),
      ev({ mention_id: 1, attribute: "c", quote: "wifi — fast" }),
      ev({ mention_id: 1, attribute: "d", quote: "wifi - fast" }),
    ];
    const [card] = evidenceBySource(rows);
    expect(card?.quotes).toHaveLength(4);
  });

  it("accented text and emoji are kept as written and grouped exactly", () => {
    const rows = [
      ev({ mention_id: 1, attribute: "a", quote: "Café au lait ☕️" }),
      ev({ mention_id: 1, attribute: "b", quote: " Café  au lait ☕️" }),
      ev({ mention_id: 1, attribute: "c", quote: "Cafe au lait ☕️" }),
    ];
    const [card] = evidenceBySource(rows);
    expect(card?.quotes).toHaveLength(2);
    expect(normalise(card?.quotes[0]?.quote ?? "")).toBe("Café au lait ☕️");
    expect(attributesOf(card?.quotes[0] as QuoteGroup)).toEqual(["a", "b"]);
    expect(card?.quotes[1]?.quote).toBe("Cafe au lait ☕️");
  });

  it("the same quote on two documents gives a group on each card, not one shared group", () => {
    const rows = [
      ev({ mention_id: 1, document_id: 10, attribute: "a", quote: "Same" }),
      ev({ mention_id: 2, document_id: 11, attribute: "a", quote: "Same" }),
    ];
    const cards = evidenceBySource(rows);
    expect(cards).toHaveLength(2);
    for (const card of cards) expect(card.quotes).toHaveLength(1);
  });

  it("groups keep first-seen order and supports keep input order across interleaved rows", () => {
    const rows = [
      ev({ mention_id: 1, attribute: "a", quote: "B quote" }),
      ev({ mention_id: 1, attribute: "b", quote: "A quote" }),
      ev({ mention_id: 2, attribute: "c", quote: null }),
      ev({ mention_id: 2, attribute: "d", quote: "B quote" }),
      ev({ mention_id: 1, attribute: "e", quote: "A quote" }),
    ];
    const [card] = evidenceBySource(rows);
    expect(card?.quotes.map((group) => group.quote)).toEqual([
      "B quote",
      "A quote",
      null,
    ]);
    expect(card?.quotes.map(attributesOf)).toEqual([
      ["a", "d"],
      ["b", "e"],
      ["c"],
    ]);
  });
});

describe("criterion 5: one card per document, ordered newest first", () => {
  it("two mentions with the same document_id produce one card", () => {
    const rows = [
      ev({ mention_id: 1, document_id: 10, attribute: "wifi", quote: "one" }),
      ev({ mention_id: 2, document_id: 10, attribute: "wifi", quote: "two" }),
    ];
    const cards = evidenceBySource(rows);
    expect(cards).toHaveLength(1);
    expect(outputPairs(cards)).toEqual(inputPairs(rows));
  });

  it("two mentions of one document built through evidenceRows also merge", () => {
    const dataset = makeDataset({
      documents: [documentRow({ id: 10 })],
      creators: [],
      mentions: [
        mentionRow({
          id: 1,
          document_id: 10,
          attributes: { wifi: entry("available", "fast wifi") },
        }),
        mentionRow({
          id: 2,
          document_id: 10,
          attributes: { wifi: entry("available", "fast wifi") },
        }),
      ],
    });
    const cards = evidenceBySource(evidenceRows(dataset));
    expect(cards).toHaveLength(1);
    expect(cards[0]?.quotes).toHaveLength(1);
    expect(cards[0]?.quotes[0]?.supports).toEqual([
      { mention_id: 1, attribute: "wifi", value: "available" },
      { mention_id: 2, attribute: "wifi", value: "available" },
    ]);
  });

  it("documents dated 2026-01-01, null and 2026-06-01 come back 2026-06-01, 2026-01-01, null", () => {
    const rows = [
      ev({
        mention_id: 1,
        document_id: 1,
        published_at: "2026-01-01T00:00:00+00:00",
      }),
      ev({ mention_id: 2, document_id: 2, published_at: null }),
      ev({
        mention_id: 3,
        document_id: 3,
        published_at: "2026-06-01T00:00:00+00:00",
      }),
    ];
    const cards = evidenceBySource(rows);
    expect(cards.map((card) => card.published_at)).toEqual([
      "2026-06-01T00:00:00+00:00",
      "2026-01-01T00:00:00+00:00",
      null,
    ]);
    expect(cards.map((card) => card.document_id)).toEqual([3, 1, 2]);
  });

  it("ties on published_at, and undated cards, go by document_id ascending", () => {
    const same = "2026-03-03T12:00:00+00:00";
    const rows = [
      ev({ mention_id: 1, document_id: 40, published_at: null }),
      ev({ mention_id: 2, document_id: 9, published_at: same }),
      ev({ mention_id: 3, document_id: 30, published_at: null }),
      ev({ mention_id: 4, document_id: 7, published_at: same }),
      ev({ mention_id: 5, document_id: 100, published_at: same }),
    ];
    expect(evidenceBySource(rows).map((card) => card.document_id)).toEqual([
      7, 9, 100, 30, 40,
    ]);
  });

  it("orders by instant, not by text, when offsets differ", () => {
    // 05:00+05:00 is 00:00Z, earlier than 01:00Z; a text sort gets it wrong.
    const rows = [
      ev({
        mention_id: 1,
        document_id: 1,
        published_at: "2026-01-01T05:00:00+05:00",
      }),
      ev({
        mention_id: 2,
        document_id: 2,
        published_at: "2026-01-01T01:00:00+00:00",
      }),
    ];
    expect(evidenceBySource(rows).map((card) => card.document_id)).toEqual([
      2, 1,
    ]);
  });

  it("a document missing from the dataset still gets a card with null fields", () => {
    const rows = [
      ev({
        document_id: 77,
        document_url: null,
        document_title: null,
        source_type: null,
        published_at: null,
        creator_name: null,
        account_handle: null,
      }),
    ];
    const [card] = evidenceBySource(rows);
    expect(card).toMatchObject({
      document_id: 77,
      document_url: null,
      document_title: null,
      source_type: null,
      published_at: null,
      author: null,
    });
  });

  it("returns no cards for no rows", () => {
    expect(evidenceBySource([])).toEqual([]);
  });

  it("gives the same result when called twice on the same rows", () => {
    const rows = fixtureCafeRows(739);
    expect(evidenceBySource(rows)).toEqual(evidenceBySource(rows));
  });
});

describe("criterion 6: author and sentiments", () => {
  it("author is creator_name when it is not blank", () => {
    const [card] = evidenceBySource([
      ev({ creator_name: "Some Creator", account_handle: "somehandle" }),
    ]);
    expect(card?.author).toBe("Some Creator");
  });

  it("author falls back to account_handle when creator_name is null, empty or blank", () => {
    for (const creator_name of [null, "", "   ", "\t"]) {
      const [card] = evidenceBySource([
        ev({ creator_name, account_handle: "somehandle" }),
      ]);
      expect(card?.author, JSON.stringify(creator_name)).toBe("somehandle");
    }
  });

  it("author is null when both creator_name and account_handle are blank", () => {
    for (const [creator_name, account_handle] of [
      [null, null],
      ["", ""],
      ["  ", " \n"],
      [null, "   "],
    ] as const) {
      const [card] = evidenceBySource([ev({ creator_name, account_handle })]);
      expect(
        card?.author,
        JSON.stringify([creator_name, account_handle]),
      ).toBeNull();
    }
  });

  it("author comes from the creator through evidenceRows", () => {
    const dataset = makeDataset({
      documents: [
        documentRow({ id: 10, creator_id: 100, account_handle: "handle10" }),
      ],
      creators: [creatorRow({ id: 100, name: "Named Creator" })],
      mentions: [
        mentionRow({
          document_id: 10,
          attributes: { wifi: entry("available", "q") },
        }),
      ],
    });
    const [card] = evidenceBySource(evidenceRows(dataset));
    expect(card?.author).toBe("Named Creator");
  });

  it("sentiments lists distinct non-blank values in first-seen order", () => {
    const rows = [
      ev({ mention_id: 1, attribute: "a", quote: "Q", sentiment: "mixed" }),
      ev({ mention_id: 2, attribute: "a", quote: "Q", sentiment: null }),
      ev({ mention_id: 3, attribute: "a", quote: "Q", sentiment: "positive" }),
      ev({ mention_id: 4, attribute: "a", quote: "Q", sentiment: "   " }),
      ev({ mention_id: 5, attribute: "a", quote: "Q", sentiment: "mixed" }),
      ev({ mention_id: 6, attribute: "a", quote: "Q", sentiment: "" }),
    ];
    const [card] = evidenceBySource(rows);
    expect(card?.quotes).toHaveLength(1);
    expect(card?.quotes[0]?.sentiments).toEqual(["mixed", "positive"]);
  });

  it("sentiments is empty when every row's sentiment is blank", () => {
    const [card] = evidenceBySource([
      ev({ mention_id: 1, sentiment: null }),
      ev({ mention_id: 2, sentiment: " " }),
    ]);
    expect(card?.quotes[0]?.sentiments).toEqual([]);
  });

  it("sentiments belong to their own quote group", () => {
    const rows = [
      ev({
        mention_id: 1,
        attribute: "a",
        quote: "One",
        sentiment: "positive",
      }),
      ev({
        mention_id: 2,
        attribute: "a",
        quote: "Two",
        sentiment: "negative",
      }),
    ];
    const [card] = evidenceBySource(rows);
    expect(card?.quotes.map((group) => group.sentiments)).toEqual([
      ["positive"],
      ["negative"],
    ]);
  });
});

describe("criterion 7: parseEvidenceView", () => {
  it('"source" gives "source"', () => {
    const view: EvidenceView = parseEvidenceView("source");
    expect(view).toBe("source");
  });

  it.each([
    ["undefined", undefined],
    ["empty", ""],
    ["Source", "Source"],
    ["attribute", "attribute"],
    ["x", "x"],
    ["SOURCE", "SOURCE"],
    ["padded", " source"],
    ["trailing space", "source "],
    ["prefix", "sourc"],
    ["longer", "sources"],
    ["zero-width", "source​"],
  ] as const)('%s gives "attribute"', (_label, value) => {
    expect(parseEvidenceView(value)).toBe("attribute");
  });

  it('["source", "attribute"] gives "source" (first element)', () => {
    expect(parseEvidenceView(["source", "attribute"])).toBe("source");
  });

  it('an array whose first element is not exactly "source" gives "attribute"', () => {
    expect(parseEvidenceView(["attribute", "source"])).toBe("attribute");
    expect(parseEvidenceView([])).toBe("attribute");
    expect(parseEvidenceView(["Source"])).toBe("attribute");
    expect(parseEvidenceView([""])).toBe("attribute");
  });
});

describe("criterion 8: the input is not changed", () => {
  it("leaves the fixture rows deep-equal to a copy taken before", () => {
    const rows = fixtureCafeRows(739);
    const before = structuredClone(rows);
    evidenceBySource(rows);
    expect(rows).toEqual(before);
  });

  it("works on frozen rows (no write to the array or any row)", () => {
    const rows = deepFreeze([
      ev({ mention_id: 2, document_id: 2, published_at: null, quote: "  b " }),
      ev({ mention_id: 1, document_id: 1, value: ["x", "y"], quote: null }),
      ev({ mention_id: 3, document_id: 1, sentiment: null }),
    ]);
    const before = structuredClone(rows);
    expect(() => evidenceBySource(rows)).not.toThrow();
    expect(rows).toEqual(before);
  });
});
