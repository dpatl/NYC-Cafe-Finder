// @vitest-environment node
//
// Task 460, acceptance criteria 1, 2 and 10: the shown form of an address.
//
// Surface pinned here (opportunity 100 reuses it):
// `web/src/lib/public/display-address.ts` exports
//   displayAddress(address: string): string
//
// Left open by the spec, so not decided here: small words inside an address
// ("AVENUE OF THE AMERICAS"), initials such as "JFK", and "MCGUINNESS".
//
// Imported by path so the type-check passes before the file exists.
// `server-only` is not mocked: the real package throws here.
import { existsSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  ADDRESS_SAMPLE,
  ADDRESSES_AS_STORED,
  KNOWN_ADDRESS_MISSES,
  ODD_ADDRESSES,
  OPEN_ADDRESSES,
} from "../../../tests/helpers/display-addresses";
import { webPath } from "../../../tests/helpers/repo";
import { loadFixture } from "../../../tests/helpers/rows";

const MODULE = "src/lib/public/display-address.ts";

let displayAddress: (address: string) => string;

beforeAll(async () => {
  const file = webPath(MODULE);
  const loaded = existsSync(file)
    ? ((await import(/* @vite-ignore */ file)) as {
        displayAddress?: typeof displayAddress;
      })
    : {};
  displayAddress =
    loaded.displayAddress ??
    (() => {
      throw new Error(`Expected web/${MODULE} to export displayAddress`);
    });
});

const isCapitals = (text: string) =>
  /\p{Lu}/u.test(text) && !/\p{Ll}/u.test(text);

describe("criterion 1: an address in capitals is shown in title case", () => {
  it.each([
    ["148 GRAND STREET", "148 Grand Street"],
    ["450 PARK AVENUE SOUTH", "450 Park Avenue South"],
    ["9 E 90TH ST", "9 E 90th St"],
  ])("%s is %s", (stored, shown) => {
    expect(displayAddress(stored)).toBe(shown);
  });

  it.each(["N", "S", "E", "W", "NE", "NW", "SE", "SW"])(
    "the compass letters %s stay, first, inside and last",
    (letters) => {
      expect(displayAddress(`12 ${letters} OAK ST`)).toBe(
        `12 ${letters} Oak St`,
      );
      expect(displayAddress(`12 OAK ST ${letters}`)).toBe(
        `12 Oak St ${letters}`,
      );
      expect(displayAddress(`${letters} OAK ST, FLR 2`)).toBe(
        `${letters} Oak St, Flr 2`,
      );
    },
  );

  it.each([
    ["12 NEW ST", "12 New St"],
    ["5 SEA GATE AVE", "5 Sea Gate Ave"],
    ["7 SWAN ST", "7 Swan St"],
    ["1 WEST END AVE", "1 West End Ave"],
    ["3 NEWEL ST", "3 Newel St"],
  ])(
    "compass letters that only start a word are not kept: %s",
    (stored, shown) => {
      expect(displayAddress(stored)).toBe(shown);
    },
  );

  it.each([
    ["8 ST MARK'S PLACE", "8 St Mark's Place"],
    ["8 ST MARK’S PLACE", "8 St Mark’s Place"],
  ])(
    "the S after an apostrophe is not a compass letter: %s",
    (stored, shown) => {
      expect(displayAddress(stored)).toBe(shown);
    },
  );

  it.each([
    ["1ST", "1st"],
    ["2ND", "2nd"],
    ["3RD", "3rd"],
    ["5TH", "5th"],
    ["11TH", "11th"],
    ["21ST", "21st"],
    ["102ND", "102nd"],
    ["129TH", "129th"],
  ])("the ordinal %s is %s", (stored, shown) => {
    expect(displayAddress(`60 W ${stored} ST`)).toBe(`60 W ${shown} St`);
    expect(displayAddress(`60 ${stored}, FLR 2`)).toBe(`60 ${shown}, Flr 2`);
  });

  it("a number is not made an ordinal, and no street word is rewritten", () => {
    expect(displayAddress("505 8 AVENUE")).toBe("505 8 Avenue");
    expect(displayAddress("8 AVENUE")).toBe("8 Avenue");
    expect(displayAddress("61-35 JUNCTION BLVD")).toBe("61-35 Junction Blvd");
  });

  it.each([...ODD_ADDRESSES])(
    "odd live address: $stored",
    ({ stored, expected }) => {
      expect(displayAddress(stored)).toBe(expected);
    },
  );

  it("accented capitals, composed or with separate marks", () => {
    expect(displayAddress("1 RUE ÉTÉ")).toBe("1 Rue Été");
    expect(displayAddress("1 CAFE\u0301S ROAD")).toBe("1 Cafe\u0301s Road");
  });
});

describe("criterion 1: any lower-case letter means exactly as stored", () => {
  it.each([...ADDRESSES_AS_STORED])("%s", (address) => {
    expect(displayAddress(address)).toBe(address);
  });

  it.each([
    ["one small letter at the end", "148 GRAND STREEt"],
    ["only an ordinal is small", "9 E 90th ST"],
    ["the only small letter is accented", "1 RUE ÉTé"],
    ["spaces around and inside", "  174  Grand St "],
    ["empty", ""],
    ["spaces only", " \t "],
    ["digits and signs", "49 1/2 #3"],
    ["another script", "台北路 12"],
    ["emoji and zero-width space", "☕️\u200b"],
  ])("%s", (_label, address) => {
    expect(displayAddress(address)).toBe(address);
  });
});

describe("criterion 2: 100 random live addresses", () => {
  it("the sample is 100 different cafes, all stored in capitals", () => {
    expect(ADDRESS_SAMPLE).toHaveLength(100);
    expect(new Set(ADDRESS_SAMPLE.map(({ id }) => id)).size).toBe(100);
    expect(ADDRESS_SAMPLE.filter(({ stored }) => !isCapitals(stored))).toEqual(
      [],
    );
  });

  it("at least 95 are as expected, and every miss is a listed one", () => {
    const misses = ADDRESS_SAMPLE.filter(
      ({ stored, expected }) => displayAddress(stored) !== expected,
    );
    expect(100 - misses.length).toBeGreaterThanOrEqual(95);
    expect(
      misses
        .filter(({ stored }) => !KNOWN_ADDRESS_MISSES.includes(stored))
        .map(({ stored }) => `${stored} -> ${displayAddress(stored)}`),
    ).toEqual([]);
  });
});

describe("sweep: every sampled address", () => {
  const all = () => [
    ...ADDRESS_SAMPLE.map(({ stored }) => stored),
    ...ODD_ADDRESSES.map(({ stored }) => stored),
    ...OPEN_ADDRESSES,
    ...ADDRESSES_AS_STORED,
    ...loadFixture().cafes.flatMap(({ address }) => address ?? []),
  ];

  it("only the case of letters changes, never a character", () => {
    for (const address of all()) {
      expect(displayAddress(address).toUpperCase()).toBe(address.toUpperCase());
    }
  });

  it("no word of four or more letters stays in capitals", () => {
    const shouting = all()
      .filter(isCapitals)
      .flatMap((address) => displayAddress(address).match(/\p{L}{4,}/gu) ?? [])
      .filter(isCapitals);
    expect(shouting).toEqual([]);
  });

  it("the shown form is shown the same again", () => {
    for (const address of all()) {
      const shown = displayAddress(address);
      expect(displayAddress(shown)).toBe(shown);
    }
  });
});

describe("criterion 10: pure and client safe", () => {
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
