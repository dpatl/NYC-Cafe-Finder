// Task 461: reading the cafe sheet at `/cafes/<id>` as a visitor meets it, by
// roles, names and texts, against the model `cafeSheet` gives. Test-only.
import { within } from "@testing-library/react";
import { expect } from "vitest";
import type { Cafe } from "@/lib/data/types";
import type { CafeSheet } from "@/lib/public/cafe-sheet";
import { cafeRow } from "./rows";

export const NOTHING_KNOWN =
  "Not enough info yet to say what it is like to work here.";

/** What a missing value must never be shown as. */
export const PLACEHOLDER =
  /\bnull\b|undefined|\bNaN\b|not set|unknown|not recorded|\[object|no info|\bn\/a\b/i;

export const oneSpace = (text: string | null | undefined): string =>
  (text ?? "").replace(/\s+/g, " ").trim();

/** Whether a visitor can meet it: the list behind a cafe may stay, hidden. */
export function isShown(element: Element): boolean {
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    if (at.hasAttribute("hidden")) return false;
    if (at.classList.contains("hidden")) return false;
    if (at.classList.contains("invisible")) return false;
    const { display, visibility } = (at as HTMLElement).style ?? {};
    if (display === "none" || visibility === "hidden") return false;
  }
  return true;
}

/** The text a visitor sees, without what only a screen reader says. */
export function seen(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  for (const each of copy.querySelectorAll(".sr-only, svg, [hidden]")) {
    each.remove();
  }
  return oneSpace(copy.textContent);
}

export const shownSheets = (root: ParentNode): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>('[data-slot="sheet"]')].filter(
    isShown,
  );

const holdsCafe = (sheet: Element) => sheet.querySelector("h1") !== null;

/** The one sheet that shows, which must be a cafe's. */
export function cafeSheetOn(root: ParentNode): HTMLElement {
  const sheets = shownSheets(root);
  if (sheets.length !== 1 || !holdsCafe(sheets[0]!)) {
    throw new Error(
      `Expected one sheet, with the cafe's h1, in place of the list; found ${sheets.length} sheet(s): ${sheets.map((each) => seen(each).slice(0, 60)).join(" / ")}`,
    );
  }
  return sheets[0]!;
}

/** The one sheet that shows, which must be the list. */
export function listOn(root: ParentNode): HTMLElement {
  const sheets = shownSheets(root);
  if (sheets.length !== 1 || holdsCafe(sheets[0]!)) {
    throw new Error("Expected the list, and no cafe's sheet");
  }
  return sheets[0]!;
}

/** What shows at every height: the grab bar and header. */
export function headOf(sheet: HTMLElement): HTMLElement {
  const head = sheet.querySelector('[data-slot="sheet-grab"]')?.parentElement;
  if (!head) throw new Error("The sheet has no grab bar");
  return head;
}

export const h2 = (root: HTMLElement, name: string): HTMLElement | null =>
  within(root).queryByRole("heading", { level: 2, name });

export const linkNamed = (root: HTMLElement, name: RegExp) =>
  within(root).queryAllByRole<HTMLAnchorElement>("link", { name });

export const isBefore = (first: Node, second: Node): boolean =>
  (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !==
  0;

/** The rows of the first list after "Good to know". */
export function factRows(sheet: HTMLElement): HTMLElement[] {
  const title = h2(sheet, "Good to know");
  if (title === null) return [];
  const list = [...sheet.querySelectorAll("ul, ol")].find((each) =>
    isBefore(title, each),
  );
  if (list === undefined) throw new Error('No list under "Good to know"');
  return [...list.querySelectorAll("li")];
}

/** Boxes that hold nothing, and texts that are only a mark. */
export function emptyParts(sheet: HTMLElement): string[] {
  const parts = sheet.querySelectorAll(
    "section, article, header, footer, h1, h2, h3, p, ul, ol, li, dl, dt, dd, address, a, figure",
  );
  return [...parts]
    .filter((each) => {
      const text = seen(each);
      // A list of names only for screen readers would still be a gap.
      return text === "" ? true : /^[-–—·|,./?]+$/.test(text);
    })
    .map((each) => each.outerHTML.slice(0, 120));
}

/** Everything the sheet must show for a cafe, and that it shows no more. */
export function expectSheet(root: HTMLElement, model: CafeSheet): HTMLElement {
  const about = `cafe ${model.id}`;
  const sheet = cafeSheetOn(root);
  const all = sheet.ownerDocument.querySelectorAll("h1");
  expect(all, `${about}: the page's h1`).toHaveLength(1);
  const h1 = all[0]!;
  // Compared as one line: a stored name can hold two spaces.
  expect(oneSpace(h1.textContent), about).toBe(oneSpace(model.name));

  // Both are in the part that shows at peek, the name first.
  const head = headOf(sheet);
  expect(head.contains(h1), `${about}: the name is in the header`).toBe(true);
  expect(seen(head).startsWith(oneSpace(model.name)), about).toBe(true);
  if (model.area !== null) expect(seen(head), about).toContain(model.area);

  const directions = linkNamed(sheet, /^Directions/);
  const website = linkNamed(sheet, /^Website/);
  const apple = linkNamed(sheet, /^Open in Apple Maps/);
  const hrefs = (links: HTMLElement[]) =>
    links.map((link) => link.getAttribute("href"));
  expect(hrefs(directions), `${about}: Directions`).toEqual(
    model.directions ? [model.directions.google] : [],
  );
  expect(hrefs(website), `${about}: Website`).toEqual(
    model.website ? [model.website.href] : [],
  );
  for (const link of sheet.querySelectorAll<HTMLAnchorElement>(
    'a[href^="http"]',
  )) {
    expect([link.target, link.rel], `${about}: ${link.href}`).toEqual([
      "_blank",
      "noopener noreferrer",
    ]);
  }

  const good = h2(sheet, "Good to know");
  expect(factRows(sheet).map(seen), `${about}: Good to know`).toEqual(
    model.goodToKnow.map(({ label }) => oneSpace(label)),
  );
  expect(good !== null, `${about}: the heading`).toBe(
    model.goodToKnow.length > 0,
  );
  const known =
    model.goodToKnow.length + model.likes.length + model.complaints.length > 0;
  expect(
    seen(sheet).split(NOTHING_KNOWN).length - 1,
    `${about}: the quiet line`,
  ).toBe(known ? 0 : 1);

  const place = h2(sheet, "Address");
  expect(place !== null, `${about}: Address`).toBe(model.address !== null);
  if (place !== null && model.address !== null) {
    const line = [...sheet.querySelectorAll("*")].filter(
      (each) => seen(each) === oneSpace(model.address),
    );
    expect(line.length, `${about}: the address`).toBeGreaterThan(0);
    expect(isBefore(place, line[0]!), about).toBe(true);
    expect(hrefs(apple), `${about}: Apple Maps`).toEqual([
      model.directions!.apple,
    ]);
    expect(isBefore(place, apple[0]!), about).toBe(true);
  }

  const order = [h1, ...directions, ...website, good, place].filter(
    (each) => each !== null,
  );
  for (const [i, part] of order.slice(1).entries()) {
    expect(isBefore(order[i]!, part), `${about}: the order`).toBe(true);
  }

  expect(emptyParts(sheet), `${about}: empty parts`).toEqual([]);
  expect(seen(sheet), about).not.toMatch(PLACEHOLDER);
  // Of the page this replaces.
  expect(seen(root), about).not.toMatch(
    /Working here|Find it|Back to the search|We have no details/,
  );
  return sheet;
}

/**
 * More rows of `cafes` that a sheet could trip over, read with a read-only
 * select on 2026-12-31: long names with brackets, names with no Latin letters
 * or two scripts, an address in Vietnamese, addresses that are one word, and
 * cafes that lack a zip code, a borough or an address. Business data only; the
 * longest website was left out, it carries a click id.
 */
export const SHEET_LIVE_CAFES: readonly Cafe[] = `
4588|Cafe Istanbul Mediterranean Restaurant and Hookah Lounge|25 47 Steinway|Queens|11103|cafeistanbulny.com|40.7667808532715|-73.9122886657715
1035|KINGSBREW COFFEE COMPANY (KINGSBOURGH COMMUNITY COLLEGE)|2001 ORIENTAL BOULEVARD|Brooklyn|11235|-|40.578489686498|-73.934899899994
1644|ST JOHN'S UNIVERSITY LIBRARY CAFE (St.Augustine Hall)|80-00 UTOPIA PARKWAY|Queens|11432|-|40.722181430104|-73.790333193132
2615|茶水站|47-16 Bell Blvd|Queens|11361|teastationny.com/menu.aspx|40.7565288543701|-73.7675437927246
2459|秦記桂林米粉 & In Cha印茶|6003 7th Ave|Brooklyn|11220-4104|tasteofguilin.com|40.6365833282471|-74.0117797851562
4587|Möge Tee 愿茶|140 Lawrence St|Brooklyn|11201|mogeteedtbk.com|40.6919612884521|-73.9862670898438
3902|Apartment Ra’el|1124 Bedford Ave|Brooklyn|11216|instagram.com/apartmentrael.nyc|40.6861515045166|-73.9546203613281
3878|Daisy coffee & tea|509, khóm 1, phường 1, thị xã Giá Rai, tỉnh Bạc liêu|Queens|11361|-|40.7629566192627|-73.7784996032715
4158|World Bean|John F Kennedy International Airport Queens, Terminal 2|Queens|11437|otgexp.com/experience_locations/john-f-kennedy-airport|40.6586780548096|-73.7953224182129
2870|Min Matcha|Eleven|Manhattan|10016|miamica.com|40.7468585968018|-73.9845542907715
3676|Pueblo Querido Coffee Roasters Café de Colombia|-|Queens|11101|pqcoffeeroasters.com|40.7499237060547|-73.9362106323242
3516|Lavazza|-|Manhattan|10006|-|40.7103271484375|-74.0123138427734
303|BROOKLYN TEA & MARKET|4A CENTRAL TERMINAL AREA|Queens|-|-|-|-
421|CARDINAL CAFE|9420 GUY R BREWER BLVD|-|11451|-|-|-
1115|LAUNDRY & LATTE|6 COLUMBIA PL|-|08550|-|-|-
`
  .trim()
  .split("\n")
  .map((row) => {
    const [id, name, address, borough, zipcode, website, lat, lng] = row
      .split("|")
      .map((cell) => (cell === "-" ? null : cell));
    return cafeRow({
      id: Number(id),
      name: name!,
      address,
      borough,
      zipcode,
      website,
      latitude: lat == null ? null : Number(lat),
      longitude: lng == null ? null : Number(lng),
    });
  });
