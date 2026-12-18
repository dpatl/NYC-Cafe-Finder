// @vitest-environment node
//
// Task 208, acceptance criterion 1: `rowsPageSize(raw)` turns the value of
// EXPLORE_ROWS_PAGE_SIZE into the rows page size of `/explore`. A whole
// number from 1 to 50 is used; anything else gives ROWS_PAGE_SIZE (50).
//
// Readings chosen where the spec left room (the implementer follows these):
// - The helper lives in `explore-url.ts`, beside ROWS_PAGE_SIZE, and is pure:
//   it takes the raw string and never reads process.env itself.
// - " 20 " (surrounding spaces) gives 50: only plain ASCII digits are a whole
//   number, as `parsePage` already reads `page`. The same holds for tabs,
//   newlines, zero-width characters, signs, exponents, hex and non-ASCII
//   digits.
import { describe, expect, it } from "vitest";
import { ROWS_PAGE_SIZE, rowsPageSize } from "./explore-url";

describe("criterion 1: rowsPageSize reads the test-only page size", () => {
  it("ROWS_PAGE_SIZE is still exported and still 50", () => {
    expect(ROWS_PAGE_SIZE).toBe(50);
  });

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["zero", "0"],
    ["negative", "-5"],
    ["over 50", "51"],
    ["not a number", "abc"],
    ["a decimal", "20.5"],
  ] as const)("%s (%j) gives 50", (_label, raw) => {
    expect(rowsPageSize(raw)).toBe(50);
  });

  it.each([
    ["20", 20],
    ["1", 1],
    ["50", 50],
  ] as const)("%j gives %i", (raw, size) => {
    expect(rowsPageSize(raw)).toBe(size);
  });

  it('" 20 " with surrounding spaces gives 50, not 20 (only bare digits count)', () => {
    expect(rowsPageSize(" 20 ")).toBe(50);
  });

  it("every whole number from 1 to 50 is used as given", () => {
    for (let size = 1; size <= 50; size += 1) {
      expect(rowsPageSize(String(size)), String(size)).toBe(size);
    }
  });

  it.each([
    ["one below the lowest", "0", 50],
    ["the lowest", "1", 1],
    ["the second", "2", 2],
    ["one below the highest", "49", 49],
    ["the highest", "50", 50],
    ["one above the highest", "51", 50],
    ["far above", "1000", 50],
    ["past a safe integer", "9007199254740993", 50],
    ["huge", "9".repeat(400), 50],
  ] as const)("boundary: %s (%s) gives %i", (_label, raw, size) => {
    expect(rowsPageSize(raw)).toBe(size);
  });

  it.each([
    ["whitespace only", "   "],
    ["a tab", "\t"],
    ["leading space", " 20"],
    ["trailing space", "20 "],
    ["trailing newline", "20\n"],
    ["a plus sign", "+20"],
    ["minus zero", "-0"],
    ["minus one", "-1"],
    ["a whole decimal", "20.0"],
    ["a trailing dot", "20."],
    ["a leading dot", ".5"],
    ["an exponent", "2e1"],
    ["hex", "0x14"],
    ["binary", "0b10100"],
    ["an underscore separator", "1_0"],
    ["a comma", "2,0"],
    ["digits then letters", "20abc"],
    ["letters then digits", "abc20"],
    ["units", "20px"],
    ["Infinity", "Infinity"],
    ["NaN", "NaN"],
    ["the word true", "true"],
    ["null as text", "null"],
    ["undefined as text", "undefined"],
    ["full-width digits", "\uFF12\uFF10"],
    ["Arabic-Indic digits", "\u0662\u0660"],
    ["a zero-width space before", "\u200B20"],
    ["a zero-width joiner inside", "2\u200D0"],
    ["a non-breaking space after", "20\u00A0"],
    ["a combining mark after", "20\u0301"],
    ["an emoji", "\u0032\uFE0F\u20E3\u0030"],
    ["two numbers", "20 30"],
    ["a range", "1-50"],
    ["JSON", "[20]"],
  ] as const)("adversarial: %s (%j) gives 50", (_label, raw) => {
    expect(rowsPageSize(raw)).toBe(50);
  });

  it("a value of the wrong type at run time gives 50, never throws", () => {
    const call = rowsPageSize as (raw: unknown) => number;
    for (const raw of [null, 20, 20.5, true, {}, ["20"], Symbol.iterator]) {
      expect(call(raw), String(typeof raw)).toBe(50);
    }
  });

  it("is pure: the same input always gives the same size, whatever the environment holds", () => {
    const before = process.env.EXPLORE_ROWS_PAGE_SIZE;
    process.env.EXPLORE_ROWS_PAGE_SIZE = "7";
    try {
      expect(rowsPageSize(undefined)).toBe(50);
      expect(rowsPageSize("20")).toBe(20);
      expect(rowsPageSize("20")).toBe(20);
    } finally {
      if (before === undefined) delete process.env.EXPLORE_ROWS_PAGE_SIZE;
      else process.env.EXPLORE_ROWS_PAGE_SIZE = before;
    }
  });

  it("sweep: whatever it is given, the result is a whole number from 1 to 50", () => {
    const inputs: (string | undefined)[] = [undefined];
    for (let n = -60; n <= 120; n += 1) {
      inputs.push(String(n), `${n}.5`, ` ${n}`, `${n}x`);
    }
    for (const raw of inputs) {
      const size = rowsPageSize(raw);
      expect(Number.isInteger(size), String(raw)).toBe(true);
      expect(size, String(raw)).toBeGreaterThanOrEqual(1);
      expect(size, String(raw)).toBeLessThanOrEqual(50);
      if (raw !== undefined && /^[0-9]+$/.test(raw)) {
        const n = Number(raw);
        expect(size, raw).toBe(n >= 1 && n <= 50 ? n : 50);
      } else {
        expect(size, String(raw)).toBe(50);
      }
    }
  });
});
