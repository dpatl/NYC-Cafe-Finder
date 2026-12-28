// Task 312: made-up opening hours and photo rows for the public cafe page
// tests (src/lib/public/cafe-page-hours-photo.test.ts and
// tests/cafe-page-hours-photo.test.tsx). Test-only.
//
// No real row exists to copy: on 2026-12-28 a read-only count found
// opening_hours null on all 4,648 cafes, and the database has no photo column.
// The hours follow the OpenStreetMap opening_hours format.
import type { PublicDataset } from "../../src/lib/public/data";

export type PhotoRow = NonNullable<PublicDataset["photos"]>[number];

export function photoRow(overrides: Partial<PhotoRow> = {}): PhotoRow {
  return {
    cafe_id: 1,
    image_url: "https://images.example.test/front.jpg",
    source_url: "https://example.test/photos/front",
    credit: "A. Tester, CC BY 4.0",
    ...overrides,
  };
}

/** Stored hours text, and the lines a page shows for it. */
export const HOURS: ReadonlyArray<readonly [string, readonly string[]]> = [
  [
    "Mo-Fr 07:00-19:00; Sa,Su 08:00-18:00",
    ["Mo-Fr 07:00-19:00", "Sa,Su 08:00-18:00"],
  ],
  ["Mo-Fr 07:00-19:00", ["Mo-Fr 07:00-19:00"]],
  ["24/7", ["24/7"]],
  [";Mo 07:00-19:00;;  ; Tu off ;", ["Mo 07:00-19:00", "Tu off"]],
  ["Mo 07:00-19:00;Tu off", ["Mo 07:00-19:00", "Tu off"]],
  ["\n Mo 07:00-19:00 ;\tTu off\r\n", ["Mo 07:00-19:00", "Tu off"]],
  // Only ";" splits: not a comma, "||", a line break or a full-width semicolon.
  [
    "Mo-Fr 07:00-12:00,13:00-19:00 || by appointment",
    ["Mo-Fr 07:00-12:00,13:00-19:00 || by appointment"],
  ],
  ["Mo 7-9； Tu 7-9", ["Mo 7-9； Tu 7-9"]],
  // Past midnight, out of day order and contradictory: said as stored.
  [
    "Su 08:00-02:00; Mo off; Su off; PH off",
    ["Su 08:00-02:00", "Mo off", "Su off", "PH off"],
  ],
  // The same line twice.
  ["Mo off; Mo off", ["Mo off", "Mo off"]],
  [
    "Mon–Fri 7 am–7 pm; ferme\u0301 ☕",
    ["Mon–Fri 7 am–7 pm", "ferme\u0301 ☕"],
  ],
  [
    "<img src=x onerror=alert(312)>; Mo &amp Tu",
    ["<img src=x onerror=alert(312)>", "Mo &amp Tu"],
  ],
];

export const NO_HOURS = [null, "", " ; ", ";", ";;;", "   ", "\n\t", "\u00a0;"];

/** Not an absolute http(s) address, or one that hides the host it opens. */
export const BAD_ADDRESSES = [
  "javascript:alert(312)",
  "JaVaScRiPt:alert(312)",
  "java\nscript:alert(312)",
  "javascript://example.test/%0aalert(312)",
  "data:image/svg+xml,<svg onload=alert(312)>",
  "data:image/png;base64,iVBORw0KGgo=",
  "DATA:text/html,x",
  "blob:https://example.test/312",
  "vbscript:x",
  "file:///etc/passwd",
  "ftp://example.test/a.jpg",
  "",
  "   ",
  "null",
  "a.jpg",
  "/a.jpg",
  "./a.jpg",
  "../a.jpg",
  "?a=1",
  "#a",
  "//example.test/a.jpg",
  // A website may lack its scheme; an absolute address may not.
  "images.example.test/a.jpg",
  "http://",
  "https://",
  "https:example.test/a.jpg",
  "https:/example.test/a.jpg",
  // A user name or password, also behind extra slashes or a backslash.
  "https://user@example.test/a.jpg",
  "https://user:pw@example.test/a.jpg",
  "https://example.com@evil.test/a.jpg",
  "https:///user:pw@evil.test/a.jpg",
  "https://example.test\\@evil.test/a.jpg",
  "https://exa\tmple.test/a.jpg",
];

/** Unusual, but absolute http(s) addresses that open the host they show. */
export const GOOD_ADDRESSES = [
  "https://images.example.test/a.jpg",
  "http://images.example.test/a.jpg",
  "https://images.example.test/a%20b.jpg?w=1200&h=800&q=%22x%22#top",
  "https://www.example.test/@cafe/photo:1/a.jpg",
  "https://cdn.example.test/r?u=https://user@other.test/a.jpg",
  `https://images.example.test/${"a".repeat(2000)}.jpg`,
];
