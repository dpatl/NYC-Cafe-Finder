// Task 461: reading the cafe sheet at `/cafes/<id>` as a visitor meets it, by
// roles, names and texts, against the model `cafeSheet` gives. Test-only.
//
// Task 464: `expectSheet` is also given the cafes the sheet must suggest; without
// them it must have no such section.
import { within } from "@testing-library/react";
import { expect } from "vitest";
import { makeDataset } from "@/lib/data/testing";
import type { Cafe, Dataset } from "@/lib/data/types";
import type { CafeSheet } from "@/lib/public/cafe-sheet";
import { photoRow, type PhotoRow } from "./hours-photo";
import { NEARBY, type NearbyCafe } from "./nearby";
import { cafeRow } from "./rows";
import type { Values } from "./summary-sample";
import { overviewMentions, type OverviewMention } from "./timeline-sample";

export const NOTHING_KNOWN =
  "Not enough info yet to say what it is like to work here.";

/** Task 463: something is known, but not enough to sum it up. */
export const NO_SUMMARY = "Not enough info yet for a summary.";
export const LIKES = "What people like";
export const COMPLAINTS = "What people complain about";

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

/** The rows of the first list after a heading; none without the heading. */
export function rowsUnder(sheet: HTMLElement, name: string): HTMLElement[] {
  const title = h2(sheet, name);
  if (title === null) return [];
  const list = [...sheet.querySelectorAll("ul, ol")].find((each) =>
    isBefore(title, each),
  );
  if (list === undefined) throw new Error(`No list under "${name}"`);
  return [...list.querySelectorAll("li")];
}

export const factRows = (sheet: HTMLElement): HTMLElement[] =>
  rowsUnder(sheet, "Good to know");

/** Task 464: the rows of the suggested cafes. */
export const nearbyRows = (sheet: HTMLElement): HTMLElement[] =>
  rowsUnder(sheet, NEARBY);

/**
 * Task 464: the suggestions, each one link with name, area and distance, after
 * the quiet line and before "Address". Gives the heading and the list. The spec
 * does not say on which side of "Hours" they stand, so both are right.
 */
function expectNearby(
  sheet: HTMLElement,
  nearby: readonly NearbyCafe[],
  about: string,
): HTMLElement[] {
  const title = h2(sheet, NEARBY);
  const rows = nearbyRows(sheet);
  expect(title !== null, `${about}: "${NEARBY}"`).toBe(nearby.length > 0);
  expect(
    rows.map((row) =>
      [...row.querySelectorAll("a")].map((link) => link.getAttribute("href")),
    ),
    `${about}: the suggestions`,
  ).toEqual(nearby.map(({ id }) => [`/cafes/${id}`]));
  if (title === null) return [];

  rows.forEach((row, i) => {
    const { id, name, area, facts, distance } = nearby[i]!;
    const which = `${about}: suggestion ${id}`;
    const link = row.querySelector("a")!;
    expect(link.hasAttribute("target"), which).toBe(false);
    // All of the row is in its link, and it is the row of the lists.
    expect(seen(link), which).toBe(seen(row));
    expect(row.querySelector('[data-slot="cafe-row"]'), which).not.toBeNull();
    const text = seen(row);
    expect(text.startsWith(oneSpace(name)), `${which}: ${text}`).toBe(true);
    // The second line: what stands between the two is free.
    const line = text.slice(oneSpace(name).length).trim();
    expect(line.startsWith(area ?? ""), `${which}: ${text}`).toBe(true);
    expect(line.endsWith(distance), `${which}: ${text}`).toBe(true);
    const between = line.slice((area ?? "").length, -distance.length);
    expect(between, `${which}: ${text}`).toMatch(
      area === null ? /^$/ : /^[\s·•,|–—-]+$/,
    );
    const icons = within(row)
      .queryAllByRole("img")
      .map((each) => each.getAttribute("aria-label"));
    const names = { wifi: "Wi-Fi", outlets: "Outlets", quiet: "Quiet" };
    expect(icons.sort(), `${which}: icons`).toEqual(
      facts.map((fact) => names[fact]).sort(),
    );
  });

  const before = [LIKES, COMPLAINTS, "Good to know"].flatMap(
    (name) => h2(sheet, name) ?? [],
  );
  const quiet = [...sheet.querySelectorAll("*")].filter((each) =>
    [NOTHING_KNOWN, NO_SUMMARY].includes(seen(each)),
  );
  for (const each of [...before, ...quiet]) {
    expect(isBefore(each, title), `${about}: ${seen(each)}`).toBe(true);
  }
  const list = rows[0]!.closest<HTMLElement>("ul, ol")!;
  const address = h2(sheet, "Address");
  if (address !== null) expect(isBefore(list, address), about).toBe(true);
  return [title, list];
}

/** All that the sheet says, text by text, in its order. */
function textsOf(
  sheet: HTMLElement,
  except: readonly HTMLElement[] = [],
): string[] {
  const walker = sheet.ownerDocument.createTreeWalker(
    sheet,
    NodeFilter.SHOW_TEXT,
  );
  const texts: string[] = [];
  while (walker.nextNode() !== null) {
    const { parentElement, textContent } = walker.currentNode;
    // Marks and the "x" of Close are drawings, also when made of a character.
    if (parentElement!.closest('svg, .sr-only, [hidden], [aria-hidden="true"]'))
      continue;
    if (except.some((each) => each.contains(parentElement))) continue;
    texts.push(textContent ?? "");
  }
  return texts.map(oneSpace).filter((text) => text !== "");
}

/** The same on one line, with one space between texts. */
export const spoken = (sheet: HTMLElement): string =>
  oneSpace(textsOf(sheet).join(" "));

/** The same as the spec orders it (task 463). A part with nothing is not there. */
export function wantedWords(model: CafeSheet): string {
  const { photo, likes, complaints, goodToKnow, hours, address } = model;
  const labels = (points: ReadonlyArray<{ label: string }>) =>
    points.map(({ label }) => label);
  const part = (title: string, lines: readonly string[]) =>
    lines.length > 0 ? [title, ...lines] : [];
  const known = likes.length + complaints.length + goodToKnow.length > 0;
  return oneSpace(
    [
      photo ? `Photo: ${photo.credit}` : "",
      model.name,
      model.area ?? "",
      ...model.summary,
      model.directions ? "Directions" : "",
      model.website ? "Website" : "",
      ...part(LIKES, labels(likes)),
      ...part(COMPLAINTS, labels(complaints)),
      ...part("Good to know", labels(goodToKnow)),
      known ? (model.enoughForSummary ? "" : NO_SUMMARY) : NOTHING_KNOWN,
      ...part("Hours", hours ?? []),
      ...part("Address", address === null ? [] : [address]),
      address === null ? "" : "Open in Apple Maps",
    ].join(" "),
  );
}

/** What no sheet may say, whatever is or is not known (task 463). */
const NEVER_SAID: readonly RegExp[] = [
  /no info on/i,
  /\bclosed\b|\bopen(?:s|ed)? (?:now|today|until|till)\b/i,
  /%/,
  /\b(?:score|rating|rated)\b/i,
  /\b(?:no|not|missing|without|unknown)\b[^.\n]*\b(?:photos?|pictures?|hours)\b/i,
  /\b(?:photos?|pictures?|hours) (?:is|are|not|un|coming)/i,
  /\b(?:mentions?|sources?|creators?|quotes?|reviews?|positive|negative)\b/i,
  /\b\d+ (?:of \d+|people|visitors|videos|posts|times)\b/i,
  /\bno(?:body|\s*one)?\b[^.\n]*\bcomplain/i,
];

/** The forbidden words in what we wrote; stored texts are not ours. */
export function neverSaid(
  sheet: HTMLElement,
  model: CafeSheet,
  nearby: readonly NearbyCafe[] = [],
): string[] {
  const attributes = [...sheet.querySelectorAll("*")].flatMap((each) =>
    ["aria-label", "title", "alt"].map((name) => each.getAttribute(name) ?? ""),
  );
  let ours = [...textsOf(sheet), ...attributes].join("\n");
  for (const stored of [
    model.name,
    model.address,
    model.area,
    model.photo?.credit,
    ...(model.hours ?? []),
    ...nearby.flatMap(({ name, area }) => [name, area]),
  ]) {
    if (stored) ours = ours.replaceAll(oneSpace(stored), "#");
  }
  return NEVER_SAID.flatMap((words) => words.exec(ours)?.[0] ?? []);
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
export function expectSheet(
  root: HTMLElement,
  model: CafeSheet,
  nearby: readonly NearbyCafe[] = [],
): HTMLElement {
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
  if (model.photo === null) {
    expect(seen(head).startsWith(oneSpace(model.name)), about).toBe(true);
  }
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

  // Task 463: one paragraph, right under the name and area.
  const paragraphs = [...sheet.querySelectorAll("p")].filter(
    (each) => seen(each) === oneSpace(model.summary.join(" ")),
  );
  expect(paragraphs, `${about}: the summary`).toHaveLength(
    model.summary.length > 0 ? 1 : 0,
  );
  for (const [title, points] of [
    [LIKES, model.likes],
    [COMPLAINTS, model.complaints],
  ] as const) {
    expect(h2(sheet, title) !== null, `${about}: "${title}"`).toBe(
      points.length > 0,
    );
    expect(rowsUnder(sheet, title).map(spoken), `${about}: ${title}`).toEqual(
      points.map(({ label }) => oneSpace(label)),
    );
  }

  const good = h2(sheet, "Good to know");
  expect(factRows(sheet).map(spoken), `${about}: Good to know`).toEqual(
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

  // Every text once and in its place, and no other text.
  const suggested = expectNearby(sheet, nearby, about);
  const words = oneSpace(textsOf(sheet, suggested).join(" "));
  const points = model.likes.length + model.complaints.length;
  if (points > 0 && !model.enoughForSummary) {
    // Enough is known, but no sentence can be made of it: the spec does not
    // say whether the quiet line stands here, so both are right.
    const without = (text: string) => oneSpace(text.replace(NO_SUMMARY, ""));
    expect(without(words), about).toBe(without(wantedWords(model)));
  } else {
    expect(words, about).toBe(wantedWords(model));
  }
  expect(neverSaid(sheet, model, nearby), `${about}: forbidden words`).toEqual(
    [],
  );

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

// Task 463: made-up cafes ----------------------------------------------------

/** Cafe 1 alone; each mention is in a document of its own. */
export function oneCafe(
  readings: readonly (Values | OverviewMention)[],
  cafe: Partial<Cafe> = {},
  photos: PhotoRow[] = [],
): Dataset {
  const mentions = readings.map((one) =>
    "values" in one ? (one as OverviewMention) : { values: one as Values },
  );
  return {
    ...makeDataset({
      cafes: [cafeRow(cafe)],
      documents: [],
      mentions: overviewMentions(1, 1, mentions),
      matchReviews: [],
    }),
    photos,
  };
}

/** One line for each day. */
export const SEVEN_DAYS = [
  "Mo 07:00-19:00",
  "Tu 07:00-19:00",
  "We 07:00-19:00",
  "Th 07:00-21:00",
  "Fr 07:00-21:00",
  "Sa 08:00-21:00",
  "Su 08:00-18:00",
];

/**
 * Criterion 7: everything at once. The name (76 characters) and the address
 * (63) are the longest stored ones, of cafes 2541 and 4143; two of the items
 * and the time to go are the longest stored texts of their kind (read-only
 * selects, 2026-12-31). For the browser check, serve this from a scratch copy
 * of the fixture, with a drawing of `design/v2-mockups/photos/` as the image.
 */
export const everythingCafe = (): Dataset =>
  oneCafe(
    [
      {
        vibe: [
          "aesthetic",
          "historic",
          "bright",
          "minimal",
          "social",
          "plants",
        ],
        wifi: "good",
        outlets: "many",
        laptop_friendly: "yes",
        food: "light_menu",
        seating_types: ["communal_table", "couches"],
        what_to_order: [
          "Colombia Huila single-origin espresso",
          "hot espresso poured over cold gelato",
          "butterfly pea flower latte with oat milk",
        ],
      },
      {
        noise: "loud",
        crowding: "packed",
        seating: "limited",
        bathroom: "customers_only",
        food: "none",
        best_times: "avoid 12-3 pm weekdays, 10-4 weekends",
      },
    ],
    {
      name: "Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering",
      address:
        "HMS Host - Terminal one JFK Airport Buil, Central Terminal Area",
      borough: "Queens",
      zipcode: "11430",
      website: "example.test",
      latitude: 40.642936706543,
      longitude: -73.7907600402832,
      opening_hours: SEVEN_DAYS.join("; "),
    },
    [photoRow()],
  );
