// @vitest-environment node
//
// Task 283: four real Williamsburg cafes added to the committed fixture (287
// BRIGHT SIDE, 611 DEVOCION, 1172 LOAF ON PAPER, 2562 Café Miguel) with their
// seven live mentions and the four documents that were not there yet.
//
// Expected from the implementation: rows added to `fixtures/dataset.json`,
// `meta.counts` and `fixtures/README.md`, and one label for the match rule of
// mention 446 (tested in `src/components/conflicts/wording.test.ts` and
// `tests/rule-label-outside-area.test.tsx`).
//
// Real data: the live rows of those cafes, mentions and documents, read with
// read-only selects on 2026-12-28. All seven mentions are live (none
// superseded). Only ids, public business names, coordinates and the attribute
// values named in the acceptance criteria are repeated here.
//
// Criterion 4 (old rows unchanged) compares with
// `tests/helpers/fixture-base-rows.json`: the sha256 (first 16 characters) of
// every row of the fixture before this task, taken over the row with its keys
// sorted, so key order is free and any changed value is caught. It needs no
// git. Criterion 5 (md5 against the live rows) is done by hand in the pull
// request. Writes: none, the fixture is a file.
import { hash } from "node:crypto";
import { statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  recordedPairs,
  sqlStatements,
} from "../../../tests/helpers/fixture-checks";
import baseRows from "../../../tests/helpers/fixture-base-rows.json";
import { readWeb, webPath } from "../../../tests/helpers/repo";
import { loadFixture } from "../../../tests/helpers/rows";
import { computeConflicts } from "../conflicts";
import { datasetSchema } from "./schema";

type Row = Record<string, unknown> & { id: number };
type Section = keyof typeof baseRows.sections;
type RawDataset = Record<Section, Row[]> & {
  meta: { generated_at: string; counts: Record<string, number> };
};

const SECTIONS = Object.keys(baseRows.sections) as Section[];
const COUNTS = {
  cafes: 47,
  mentions: 72,
  documents: 39,
  creators: 5,
  matchReviews: 9,
};

/** `[id, name, latitude, longitude, work_friendly]`, live on 2026-12-28. */
const NEW_CAFES = [
  [287, "BRIGHT SIDE", 40.718483480375, -73.963698098788, null],
  [611, "DEVOCION", 40.714799471614, -73.962062415514, true],
  [1172, "LOAF ON PAPER", 40.715851632915, -73.964936848618, null],
  [2562, "Café Miguel", 40.71119689941406, -73.94672012329102, true],
] as const;
const NEW_CAFE_IDS: number[] = NEW_CAFES.map(([id]) => id);

/** `[id, cafe_id, document_id, needs_review]`, live on 2026-12-28. */
const NEW_MENTIONS = [
  [373, 2562, 192, true],
  [446, 1172, 197, true],
  [529, 2562, 204, false],
  [533, 611, 204, false],
  [2347, 1172, 467, false],
  [2409, 287, 455, false],
  [2919, 611, 486, false],
] as const;

const ADDED: Record<Section, number[]> = {
  cafes: NEW_CAFE_IDS,
  mentions: NEW_MENTIONS.map(([id]) => id),
  documents: [197, 455, 467, 486],
  creators: [],
  matchReviews: [],
};

const PAIRS = [
  "417:wifi",
  "608:crowding",
  "739:outlets",
  "1049:wifi",
  "1201:laptop_friendly",
  "1599:laptop_policy",
  "3194:wifi",
];

/** The file as committed, not the parsed (possibly stripped) output. */
const raw = (): RawDataset =>
  JSON.parse(readWeb("fixtures", "dataset.json")) as RawDataset;
const readme = (): string => readWeb("fixtures", "README.md");
const sorted = (list: string[]): string[] => [...list].sort();

/** The value with every object's keys sorted; array order is kept. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, child]) => [key, canonical(child)]),
  );
}

function rowHash(row: unknown): string {
  return hash("sha256", JSON.stringify(canonical(row))).slice(0, 16);
}

function added(section: Section): Row[] {
  const old = baseRows.sections[section] as Record<string, string>;
  return raw()[section].filter((row) => !Object.hasOwn(old, String(row.id)));
}

const mentionsOf = (cafeId: number) =>
  loadFixture().mentions.filter((mention) => mention.cafe_id === cafeId);
const confirmedOf = (cafeId: number) =>
  mentionsOf(cafeId).filter((mention) => !mention.needs_review);

describe("criterion 1: the fixture parses and holds the new totals", () => {
  it("passes datasetSchema", () => {
    const parsed = datasetSchema.safeParse(raw());
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  });

  it.each(SECTIONS)("%s has the expected number of rows", (section) => {
    expect(raw()[section]).toHaveLength(COUNTS[section]);
  });

  it("meta.counts says the same", () => {
    expect(raw().meta.counts).toEqual(COUNTS);
  });

  it.each(SECTIONS)(
    "the rows added to %s are exactly the listed",
    (section) => {
      expect(added(section).map((row) => row.id)).toEqual(ADDED[section]);
    },
  );

  it.each(SECTIONS)("%s is in id order with no repeated id", (section) => {
    const ids = raw()[section].map((row) => row.id);
    expect(ids).toEqual([...new Set(ids)].sort((a, b) => a - b));
  });

  it.each(["cafes", "mentions", "documents"] as const)(
    "every added row of %s has the same keys, in the same order, as the old rows",
    (section) => {
      const rows = added(section);
      expect(rows).toHaveLength(ADDED[section].length);
      const keys = Object.keys(raw()[section][0]!);
      for (const row of rows) {
        expect(Object.keys(row), `${section} ${row.id}`).toEqual(keys);
      }
    },
  );
});

describe("criterion 2: the four cafes are present, eligible and on the map", () => {
  it.each(NEW_CAFES)(
    "cafe %i (%s) is in Brooklyn, not excluded, with its live coordinates",
    (id, name, latitude, longitude, workFriendly) => {
      const cafe = loadFixture().cafes.find((each) => each.id === id);
      expect(cafe).toMatchObject({
        name,
        borough: "Brooklyn",
        match_exclude: null,
        latitude,
        longitude,
        work_friendly: workFriendly,
      });
    },
  );
});

describe("criterion 3: the evidence behind the example search", () => {
  it.each(NEW_MENTIONS)(
    "mention %i is on cafe %i, from document %i, with needs_review %s",
    (id, cafeId, documentId, needsReview) => {
      const mention = loadFixture().mentions.find((each) => each.id === id);
      expect(mention).toMatchObject({
        cafe_id: cafeId,
        document_id: documentId,
        needs_review: needsReview,
      });
    },
  );

  it('cafe 611 has a confirmed mention with outlets "many" and laptop_friendly "yes"', () => {
    expect(
      confirmedOf(611).some(
        ({ attributes }) =>
          attributes.outlets?.value === "many" &&
          attributes.laptop_friendly?.value === "yes",
      ),
    ).toBe(true);
  });

  it('cafe 1172 has noise "quiet" only on a mention that needs review', () => {
    const withNoise = mentionsOf(1172).filter((m) => m.attributes.noise);
    expect(withNoise.map((m) => m.attributes.noise?.value)).toEqual(["quiet"]);
    expect(withNoise.every((m) => m.needs_review)).toBe(true);
    // The cafe also has a confirmed mention, which says nothing about noise.
    expect(confirmedOf(1172).length).toBeGreaterThan(0);
  });

  it('cafe 287 has a confirmed mention with outlets "none" and wifi "none"', () => {
    expect(
      confirmedOf(287).some(
        ({ attributes }) =>
          attributes.outlets?.value === "none" &&
          attributes.wifi?.value === "none",
      ),
    ).toBe(true);
  });

  it("sweep: every attribute of an added mention keeps its quote and locator", () => {
    const rows = loadFixture().mentions.filter((mention) =>
      ADDED.mentions.includes(mention.id),
    );
    expect(rows).toHaveLength(ADDED.mentions.length);
    for (const mention of rows) {
      expect(mention.evidence?.trim(), `mention ${mention.id}`).toBeTruthy();
      for (const [key, entry] of Object.entries(mention.attributes)) {
        const at = `mention ${mention.id} ${key}`;
        expect(entry.evidence?.trim(), at).toBeTruthy();
        expect(entry.locator, at).toMatchObject({ found: true });
      }
    }
  });
});

describe("criterion 4: every old row is still there, unchanged", () => {
  it("the recorded base holds the 157 rows of the old fixture", () => {
    expect(
      SECTIONS.map((section) => Object.keys(baseRows.sections[section]).length),
    ).toEqual([43, 65, 35, 5, 9]);
  });

  it.each(SECTIONS)(
    "sweep: no old row of %s is missing or changed",
    (section) => {
      const now = new Map(
        raw()[section].map((row) => [String(row.id), rowHash(row)]),
      );
      const different = Object.entries(baseRows.sections[section])
        .filter(([id, before]) => now.get(id) !== before)
        .map(([id]) => id);
      expect(different).toEqual([]);
    },
  );

  it("meta.generated_at is unchanged", () => {
    expect(raw().meta.generated_at).toBe(baseRows.generated_at);
  });

  it("the row hash ignores key order and catches every kind of change", () => {
    const row = { id: 1, name: "Café", at: 40.5, list: ["a", "b"], none: null };
    const same = {
      none: null,
      list: ["a", "b"],
      at: 40.5,
      name: "Café",
      id: 1,
    };
    expect(rowHash(same)).toBe(rowHash(row));
    for (const change of [
      { name: "Cafe" },
      { name: "Cafe\u0301" },
      { name: "Café " },
      { at: 40.50000000000001 },
      { at: "40.5" },
      { list: ["b", "a"] },
      { none: "" },
      { extra: null },
    ]) {
      expect(rowHash({ ...row, ...change }), JSON.stringify(change)).not.toBe(
        rowHash(row),
      );
    }
  });
});

describe("criterion 6: the seven disagreeing pairs and the size limits", () => {
  it("the README lists exactly the seven pairs", () => {
    expect(
      sorted(recordedPairs(readme()).map((p) => `${p.cafeId}:${p.attribute}`)),
    ).toEqual(sorted(PAIRS));
  });

  it("the README describes cafe 611 on seating_types in prose below the list", () => {
    const section =
      readme()
        .split(/^## /m)
        .find((part) => part.startsWith("Pairs that disagree")) ?? "";
    const afterList = section.slice(section.indexOf("(3194, wifi)"));
    const prose = afterList
      .split(/\n\s*\n/)
      .filter((block) => /\b611\b/.test(block) && /seating_types/.test(block));
    expect(prose).toHaveLength(1);
    expect(prose[0]).not.toMatch(/^\s*[-*] /);
    expect(prose[0]).toMatch(/contradict|conflict|disagree/i);
  });

  it("the fixture's two seating_types of cafe 611 are couches and communal_table", () => {
    const values = mentionsOf(611)
      .filter((mention) => mention.attributes.seating_types)
      .map((mention) => [mention.id, mention.attributes.seating_types?.value]);
    expect(values).toEqual([
      [533, ["couches"]],
      [2919, ["communal_table"]],
    ]);
  });

  it("computeConflicts finds exactly those pairs, none on an added cafe", () => {
    const found = [...computeConflicts(loadFixture()).byCafe.values()]
      .flatMap((cafe) => cafe.disagreements)
      .map((each) => `${each.cafe_id}:${each.attribute}`);
    expect(sorted(found)).toEqual(sorted(PAIRS));
  });

  it("stays under 600,000 bytes, 80 cafes and 160 mentions", () => {
    expect(statSync(webPath("fixtures", "dataset.json")).size).toBeLessThan(
      600_000,
    );
    expect(raw().cafes.length).toBeLessThan(80);
    expect(raw().mentions.length).toBeLessThan(160);
  });
});

describe("criterion 7: no author of a reddit or review document is in the file", () => {
  const isPrivate = (row: Row): boolean =>
    row.creator_id === null && row.source_type !== "blog";

  it("the added reddit documents 197 and 455 have a null account", () => {
    const reddit = added("documents").filter(isPrivate);
    expect(reddit.map((row) => row.id)).toEqual([197, 455]);
    for (const row of reddit) {
      expect(row.account_handle, `document ${row.id}`).toBeNull();
      expect(row.account_url, `document ${row.id}`).toBeNull();
    }
  });

  it("the added blogs 467 and 486 keep theirs, as the README rule says", () => {
    const blogs = added("documents").filter((row) => !isPrivate(row));
    expect(blogs.map((row) => row.id)).toEqual([467, 486]);
    for (const row of blogs) {
      expect(row.account_handle, `document ${row.id}`).toBeTruthy();
      expect(row.account_url, `document ${row.id}`).toBeTruthy();
    }
  });

  it("sweep: no document in the whole file breaks the rule", () => {
    const leaks = raw()
      .documents.filter(isPrivate)
      .filter((row) => row.account_handle !== null || row.account_url !== null)
      .map((row) => row.id);
    expect(leaks).toEqual([]);
  });
});

describe("the fixture README describes the added rows", () => {
  it.each(SECTIONS)("its count table has the number of %s", (section) => {
    const line = readme()
      .split(/\r?\n/)
      .find((each) => each.startsWith(`| \`${section}\``));
    expect(Number(line?.split("|")[2]?.trim())).toBe(COUNTS[section]);
  });

  it("its statements select the added cafes and mentions", () => {
    const from = (table: string): string =>
      sqlStatements(readme())
        .map((statement) => statement.text)
        .filter((text) => new RegExp(`\\bfrom ${table}\\b`, "i").test(text))
        .join("\n");
    const lacks = (text: string, ids: number[]): number[] =>
      ids.filter((id) => !new RegExp(`\\b${id}\\b`).test(text));
    expect(lacks(from("cafes"), ADDED.cafes)).toEqual([]);
    // By their own ids or, as for the conflict cafes, by cafe id.
    const mentions = from("cafe_mentions");
    expect(
      NEW_MENTIONS.filter(
        ([id, cafeId]) =>
          lacks(mentions, [id]).length > 0 &&
          lacks(mentions, [cafeId]).length > 0,
      ),
    ).toEqual([]);
  });

  it("it says 16 cafes have a matched mention needing review, as the file does", () => {
    // 14 before; mentions 373 and 446 add cafes 2562 and 1172.
    const cafes = new Set(
      loadFixture()
        .mentions.filter((m) => m.needs_review && m.cafe_id !== null)
        .map((m) => m.cafe_id),
    );
    expect(cafes.size).toBe(16);
    const said = [
      ...readme()
        .replace(/\s+/g, " ")
        .matchAll(/(\d+) cafes with a matched mention needing review/g),
    ].map((match) => match[1]);
    expect(said).toEqual(["16"]);
  });

  it("it gives the date of the addition", () => {
    const dates = readme().match(/\b20\d\d-\d\d-\d\d\b/g) ?? [];
    expect(dates.some((date) => date >= "2026-12-28")).toBe(true);
  });
});
