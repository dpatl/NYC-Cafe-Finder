// @vitest-environment node
//
// Task 450, acceptance criteria 1, 2 and 8: the shown form of a cafe name.
//
// Surface pinned here (opportunities 100, 127 and 141 reuse it).
// `web/src/lib/public/display-name.ts` exports
//   displayName(name: string): string
//   KEPT_FORMS: Iterable<string>    the written list of kept forms, exported
//     so that every one of them is tested here, whichever are added later.
//
// Left open by the spec, so not decided here: whether a joining word inside a
// name ("AND", "AT", "OF", "THE") gets a capital, the letter after "L'" or
// "D'", and which forms are kept besides the four the spec names.
//
// Imported by path so the type-check passes before the file exists.
// `server-only` is not mocked: the real package throws here.
import { existsSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  CAPITALS_SAMPLE,
  KEPT_AS_STORED,
  KNOWN_MISSES,
  ODD_CAPITALS,
} from "../../../tests/helpers/display-names";
import { webPath } from "../../../tests/helpers/repo";
import { loadFixture } from "../../../tests/helpers/rows";

const MODULE = "src/lib/public/display-name.ts";

interface DisplayNameModule {
  displayName: (name: string) => string;
  KEPT_FORMS: Iterable<string>;
}

let displayName: DisplayNameModule["displayName"];
let keptForms: string[] = [];

beforeAll(async () => {
  const file = webPath(MODULE);
  const loaded: Partial<DisplayNameModule> = existsSync(file)
    ? ((await import(/* @vite-ignore */ file)) as Partial<DisplayNameModule>)
    : {};
  displayName =
    loaded.displayName ??
    (() => {
      throw new Error(`Expected web/${MODULE} to export displayName`);
    });
  keptForms = [...(loaded.KEPT_FORMS ?? [])];
});

/** Joining words after the first word compare without case: see the header. */
const loose = (name: string) =>
  name.replace(/(?<=\s)(?:and|at|by|for|in|of|on|or|the|to)(?=\s)/gi, (word) =>
    word.toLowerCase(),
  );

const fixtureNames = () => loadFixture().cafes.map((cafe) => cafe.name);
const isCapitals = (name: string) =>
  /\p{Lu}/u.test(name) && !/\p{Ll}/u.test(name);

describe("criterion 1: a name in capitals is shown in title case", () => {
  it.each([
    ["DEVOCION", "Devocion"],
    ["HENRY'S LOCAL", "Henry's Local"],
    ["FELIX ROASTING CO.", "Felix Roasting Co."],
  ])("%s is %s", (stored, shown) => {
    expect(displayName(stored)).toBe(shown);
  });

  it.each([
    ["ANDA BOBA TEA/RED MANGO", "Anda Boba Tea/Red Mango"],
    ["B-CUP CAFE", "B-Cup Cafe"],
    ["787 COFFEE", "787 Coffee"],
    [
      "CHA CHA MATCHA (LOCATED INSIDE MOYNIHAN TRAIN HALL)",
      "Cha Cha Matcha (Located Inside Moynihan Train Hall)",
    ],
    ["DUNKIN' / 'BASKIN ROBBINS", "Dunkin' / 'Baskin Robbins"],
    [
      "PRATT INSTITUTE HIGGINS HALL(STUDIO GRIND)",
      "Pratt Institute Higgins Hall(Studio Grind)",
    ],
  ])("words after punctuation: %s", (stored, shown) => {
    expect(displayName(stored)).toBe(shown);
  });

  it.each([
    ["MOLLY’S COFFEE HOUSE", "Molly’s Coffee House"],
    ["260‘S NEW YORK", "260‘s New York"],
    ["E&A'S BAKE N BREW", "E&A's Bake N Brew"],
  ])("the S after any apostrophe is small: %s", (stored, shown) => {
    expect(displayName(stored)).toBe(shown);
  });

  it.each([
    ["3RD FLOOR COFFEE BAR", "3rd Floor Coffee Bar"],
    ["SUR 1ST CAFE", "Sur 1st Cafe"],
    ["PERK COFFEE 2ND AVE", "Perk Coffee 2nd Ave"],
    ["CAFE CONNECT 8TH FLOOR", "Cafe Connect 8th Floor"],
  ])("an ordinal is not broken: %s", (stored, shown) => {
    expect(displayName(stored)).toBe(shown);
  });

  it("initials with full stops stay capitals", () => {
    expect(displayName("T.O.L.K. ART & COFFEE")).toBe("T.O.L.K. Art & Coffee");
  });

  it.each([
    ["MOKAFÉ", "Mokafé"],
    ["ÉPICERIE ÜBER", "Épicerie Über"],
    // The same accents as separate marks: a mark does not start a new word.
    ["CAFE\u0301S PARIS", "Cafe\u0301s Paris"],
    ["E\u0301PICERIE", "E\u0301picerie"],
  ])("accented capitals: %j", (stored, shown) => {
    expect(displayName(stored)).toBe(shown);
  });
});

describe("criterion 1: any lower-case letter means exactly as stored", () => {
  it.each([...KEPT_AS_STORED])("%s", (name) => {
    expect(displayName(name)).toBe(name);
  });

  it.each([
    ["one small letter at the end", "DEVOCIOn"],
    ["the only small letter is accented", "CAFé MIGUEL"],
    ["spaces around and inside", "  Black  Cat LES "],
    ["empty", ""],
    ["spaces only", " \t "],
    ["digits and signs", "787 & #3"],
    ["emoji only", "☕️🥐"],
    ["zero-width space", "\u200b"],
  ])("%s", (_label, name) => {
    expect(displayName(name)).toBe(name);
  });
});

describe("criterion 1: kept forms", () => {
  it.each(["BK", "II", "NYC", "LES"])("the list has %s", (form) => {
    expect(keptForms).toContain(form);
  });

  it("the list is short, in capitals, and says nothing twice", () => {
    expect(keptForms.length).toBeGreaterThanOrEqual(4);
    expect(keptForms.length).toBeLessThanOrEqual(40);
    expect(new Set(keptForms).size).toBe(keptForms.length);
    expect(keptForms.filter((form) => form !== form.toUpperCase())).toEqual([]);
  });

  it("every kept form is kept first, last, alone and in brackets", () => {
    expect(keptForms).not.toEqual([]);
    for (const form of keptForms) {
      expect(displayName(form)).toBe(form);
      expect(displayName(`${form} BAGELS`)).toBe(`${form} Bagels`);
      expect(displayName(`BAGELS ${form}`)).toBe(`Bagels ${form}`);
      expect(displayName(`BAGELS (${form})`)).toBe(`Bagels (${form})`);
    }
  });

  it.each([
    ["BK BAGELS", "BK Bagels"],
    ["ALL AMERICAN BAGEL BARISTA II", "All American Bagel Barista II"],
    ["AZALEA CAFE NYC", "Azalea Cafe NYC"],
    ["BLACK CAT LES", "Black Cat LES"],
  ])("%s is %s", (stored, shown) => {
    expect(displayName(stored)).toBe(shown);
  });

  it.each([
    ["BONSAII CAFE", "Bonsaii Cafe"],
    ["DEII CIBAO COFFEE SHOP", "Deii Cibao Coffee Shop"],
    ["LESLIE'S CAFE", "Leslie's Cafe"],
    ["BKLYN BLESS", "Bklyn Bless"],
  ])("a kept form inside a longer word is not kept: %s", (stored, shown) => {
    expect(displayName(stored)).toBe(shown);
  });
});

describe("criterion 2: 100 random live names", () => {
  it("the sample is 100 different cafes, all stored in capitals", () => {
    expect(CAPITALS_SAMPLE).toHaveLength(100);
    expect(new Set(CAPITALS_SAMPLE.map(({ id }) => id)).size).toBe(100);
    expect(CAPITALS_SAMPLE.filter(({ stored }) => !isCapitals(stored))).toEqual(
      [],
    );
  });

  it("at least 95 are as expected, and every miss is a listed one", () => {
    const misses = CAPITALS_SAMPLE.filter(
      ({ stored, expected }) => loose(displayName(stored)) !== loose(expected),
    );
    expect(100 - misses.length).toBeGreaterThanOrEqual(95);
    expect(
      misses
        .filter(({ stored }) => !KNOWN_MISSES.includes(stored))
        .map(({ stored }) => `${stored} -> ${displayName(stored)}`),
    ).toEqual([]);
  });
});

describe("sweep: every sampled name", () => {
  const all = () => [
    ...CAPITALS_SAMPLE.map(({ stored }) => stored),
    ...ODD_CAPITALS,
    ...KEPT_AS_STORED,
    ...fixtureNames(),
  ];

  it("only the case of letters changes, never a character", () => {
    for (const name of all()) {
      expect(displayName(name).toUpperCase()).toBe(name.toUpperCase());
    }
  });

  it("a name with a small letter is unchanged", () => {
    const mixed = all().filter((name) => /\p{Ll}/u.test(name));
    expect(mixed.length).toBeGreaterThan(20);
    for (const name of mixed) expect(displayName(name)).toBe(name);
  });

  it("no word of four or more letters stays in capitals, unless kept", () => {
    const shouting = all()
      .filter(isCapitals)
      .flatMap((name) => displayName(name).match(/\p{L}+/gu) ?? [])
      .filter((word) => word.length >= 4 && isCapitals(word))
      .filter((word) => !keptForms.includes(word));
    expect(shouting).toEqual([]);
  });

  it("the first letter of a name in capitals is a capital", () => {
    // Not after a digit: "3RD FLOOR" starts with "3rd".
    const capitals = all().filter(isCapitals);
    for (const name of capitals.filter((one) =>
      /^[^\p{L}\p{N}]*\p{Lu}/u.test(one),
    )) {
      expect(displayName(name)).toMatch(/^[^\p{L}]*\p{Lu}/u);
    }
  });

  it("the shown form is shown the same again", () => {
    for (const name of all()) {
      const shown = displayName(name);
      expect(displayName(shown)).toBe(shown);
    }
  });
});

describe("criterion 8: pure and client safe", () => {
  it("imports no server code and reads no clock, network or file", () => {
    const file = webPath(MODULE);
    expect(existsSync(file), `web/${MODULE} exists`).toBe(true);
    const code = readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/server-only|node:|\brequire\s*\(|\bfetch\s*\(/);
    expect(code).not.toMatch(/\bprocess\.|\bDate\b|Math\.random/);
  });
});
