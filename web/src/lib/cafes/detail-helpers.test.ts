// @vitest-environment node
//
// Task 107: the small helpers of `detail.ts` that the page relies on, and the
// choices the acceptance tests leave open (see "The cafe detail page" in
// `web/README.md`).
import { describe, expect, it } from "vitest";
import { attributeLabel, parseCafeId, safeSourceUrl } from "./detail";

describe("parseCafeId", () => {
  it.each([
    ["1", 1],
    ["739", 739],
    ["5000", 5000],
  ])("%j is cafe %i", (segment, id) => {
    expect(parseCafeId(segment)).toBe(id);
  });

  it.each(["0739", "007", "0", "00"])(
    "%j is not an id: a leading zero is not the cafe's one address",
    (segment) => {
      expect(parseCafeId(segment)).toBeNull();
    },
  );

  it.each(["", " 7", "7 ", "7.0", "-7", "+7", "1e3", "0x1f", "７", "7\n"])(
    "%j is not an id",
    (segment) => {
      expect(parseCafeId(segment)).toBeNull();
    },
  );

  it("a number too large to be exact is not an id", () => {
    expect(parseCafeId("9007199254740993")).toBeNull();
  });
});

describe("safeSourceUrl", () => {
  it.each([
    "https://example.test/a?b=1#c",
    "http://example.test",
    "HTTPS://EXAMPLE.TEST/",
  ])("keeps %j unchanged", (url) => {
    expect(safeSourceUrl(url)).toBe(url);
  });

  it.each([
    null,
    "",
    "example.test/page",
    "//example.test/page",
    "/cafes/1",
    "javascript:alert(1)",
    " https://example.test",
    "https://",
    "ftp://example.test/file",
    "mailto:someone@example.test",
  ])("%j is not a link target", (url) => {
    expect(safeSourceUrl(url)).toBeNull();
  });
});

describe("attributeLabel", () => {
  it.each([
    ["time_limit_minutes", "Time limit minutes"],
    ["wifi", "Wifi"],
    ["what_to_order", "What to order"],
    ["", ""],
    ["_", "_"],
  ])("%j reads %j", (key, label) => {
    expect(attributeLabel(key)).toBe(label);
  });
});
