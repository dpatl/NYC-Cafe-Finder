// @vitest-environment jsdom
//
// Task 282: the result card (tier 1) and the result row (tiers 2 and 3),
// acceptance criteria 3 to 8 and 10. Props: see helpers/search-items.ts.
//
// Left open, because the spec does not decide it: the order of the verdicts
// that were not asked for, and a comma before "or" in the line of unknown
// wishes.
//
// Amended by task 337: the place line is "neighborhood · address" (else the
// borough), on one line; a card says all unknown wishes in one line after its
// badges, as a row does; the focus ring and the tap area are the whole card's,
// not the name's. What is new there is in result-cards.test.tsx.
//
// Real data (read-only selects, 2026-12-28): `cafes` and `cafe_mentions` as in
// helpers/search-cafes.ts, more odd `cafes` rows in helpers/search-items.ts,
// and the committed fixture. No live address or borough is an empty string.
// Writes: none (the components only draw what they are given).
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { toPublicDataset, type PublicDataset } from "@/lib/public/data";
import type { Wish } from "@/lib/search/parse";
import type { Place } from "@/lib/search/places";
import {
  searchCafes,
  type SearchResult,
  type VerdictName,
} from "@/lib/search/search";
import { readWeb } from "./helpers/repo";
import { deepFreeze, loadFixture } from "./helpers/rows";
import {
  dataset,
  liveSample,
  searchCafe,
  searchMention,
} from "./helpers/search-cafes";
import {
  everythingIn,
  loadComponent,
  NO_DETAILS,
  noInfoLine,
  ODD_CAFES,
  placeLine,
  readItem,
  resultOf,
  textRuns,
  unknownClasses,
  WISHES,
  WORDING,
  wordingOf,
  WORK_FRIENDLY,
  wraps,
  type ItemProps,
} from "./helpers/search-items";

vi.mock("server-only", () => ({}));

let ResultCard: ComponentType<ItemProps>;
let ResultRow: ComponentType<ItemProps>;

beforeAll(async () => {
  ResultCard = await loadComponent("result-card.tsx", "ResultCard");
  ResultRow = await loadComponent("result-row.tsx", "ResultRow");
});

beforeEach(() => {
  // React reports duplicate keys and wrong nesting here.
  vi.spyOn(console, "error").mockImplementation((...args) => {
    throw new Error(`console.error: ${args.map(String).join(" ")}`);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Kind = "card" | "row";
const KINDS: Kind[] = ["card", "row"];

function show(
  kind: Kind,
  result: SearchResult,
  wishes: Wish[] = [],
  places: Place[] = [],
) {
  const Item = kind === "card" ? ResultCard : ResultRow;
  const { container } = render(
    <Item
      result={deepFreeze(result)}
      wishes={deepFreeze([...wishes])}
      places={deepFreeze([...places])}
    />,
  );
  const item = readItem(container);
  return { container, ...item, texts: item.said.map(({ text }) => text) };
}

/** Without the comma that may stand before "or". */
const plainOr = (text: string) => text.replace(/, or /g, " or ");

/** Checks all the text of a card or row against the spec. */
function expectAsSpecified(
  kind: Kind,
  result: SearchResult,
  wishes: Wish[],
  places: Place[] = [],
) {
  const { cafe, verdicts } = result;
  const about = `${kind} of cafe ${cafe.id}, asked ${wishes.join()}`;
  const { container, links, texts, place } = show(kind, result, wishes, places);

  expect(links, about).toHaveLength(1);
  expect(links[0]!.getAttribute("href"), about).toBe(`/cafes/${cafe.id}`);
  expect(links[0]!.textContent, about).toBe(cafe.name);
  expect(place, about).toBe(placeLine(cafe, places));

  const isKnown = (wish: Wish) => verdicts[wish].verdict !== "unknown";
  const words = (list: readonly Wish[]) =>
    list.map((wish) => wordingOf(wish, verdicts[wish]));
  const others = words(
    WISHES.filter((wish) => !wishes.includes(wish) && isKnown(wish)),
  );
  const said = texts.filter((text) => text !== WORK_FRIENDLY);
  if (kind === "card") {
    expect(texts.length - said.length, `${about}: badge`).toBe(
      cafe.work_friendly === true ? 1 : 0,
    );
  }
  // The badges, asked ones first, then one line for all that is unknown.
  const asked = words(wishes.filter(isKnown));
  const unknown = wishes.filter((wish) => !isKnown(wish));
  const last =
    unknown.length > 0
      ? [noInfoLine(unknown)]
      : kind === "card" && asked.length + others.length === 0
        ? [NO_DETAILS]
        : [];
  const known = said.slice(0, said.length - last.length);
  expect(known.slice(0, asked.length), about).toEqual(asked);
  expect(known.slice(asked.length).sort(), about).toEqual(others.sort());
  expect(said.slice(known.length).map(plainOr), about).toEqual(last);
  return container;
}

/** Every result of a search, on all its pages. */
function allResults(data: PublicDataset, q: string) {
  const first = searchCafes(data, q, 1);
  const results = [...first.results];
  for (let page = 2; page <= first.pageCount; page += 1) {
    results.push(...searchCafes(data, q, page).results);
  }
  const { wishes, places } = first.parsed;
  return { wishes, places, results };
}

const kindOf = ({ tier }: SearchResult): Kind => (tier === 1 ? "card" : "row");

const SEARCHES = [
  "",
  "quiet cafe with outlets",
  "outlets quiet",
  "laptop",
  "wifi seating laptop quiet outlets",
  "quiet cafe with outlets in Williamsburg",
];

describe("criterion 3: asked-for wishes come first, unknown ones last", () => {
  it("outlets yes and noise unknown, from a search for both", () => {
    const data = dataset(
      [searchCafe({ id: 611, name: "DEVOCION" })],
      [searchMention(611, { outlets: "many" })],
    );
    const { wishes, results } = allResults(data, "quiet cafe with outlets");
    const { container, texts } = show("card", results[0]!, wishes);
    expect(texts).toEqual(["Outlets", "No info on noise"]);
    expect(container.textContent).not.toMatch(/loud|no outlets/i);
  });

  it("the order is the order asked, both ways round", () => {
    const result = resultOf({}, { outlets: "yes", quiet: "no" });
    expect(show("card", result, ["quiet", "outlets"]).texts).toEqual([
      "Loud",
      "Outlets",
    ]);
    cleanup();
    expect(show("card", result, ["outlets", "quiet"]).texts).toEqual([
      "Outlets",
      "Loud",
    ]);
  });

  it("known verdicts nobody asked for follow, then the asked unknown", () => {
    const result = resultOf({}, { wifi: "yes", laptop: "no", quiet: "partly" });
    const { texts } = show("card", result, ["seating", "laptop"]);
    expect(texts[0]).toBe("No laptops");
    expect(texts.slice(1, 3).sort()).toEqual(["Moderate noise", "Wi-Fi"]);
    expect(texts.slice(3)).toEqual(["No info on seating"]);
  });

  it("an unconfirmed reading is not shown as a verdict", () => {
    const data = dataset(
      [searchCafe()],
      [searchMention(1, { noise: "quiet", outlets: "none" }, true)],
    );
    const { wishes, results } = allResults(data, "quiet outlets");
    expect(results[0]!.tier).toBe(2);
    expect(show("row", results[0]!, wishes).texts).toEqual([
      "No info on noise or outlets",
    ]);
  });
});

describe("criterion 4: the wording of each verdict", () => {
  const CASES = WISHES.flatMap((wish) =>
    (["yes", "partly", "no", "unknown", "varies"] as const).map(
      (verdict) => [wish, verdict, WORDING[wish][verdict]] as const,
    ),
  );

  it.each(CASES)("%s, %s: %s", (wish, verdict, words) => {
    for (const kind of KINDS) {
      const { said, texts } = show(kind, resultOf({}, { [wish]: verdict }), [
        wish,
      ]);
      expect(texts, kind).toEqual([words]);

      const badge = said[0]!.element.closest('[data-slot="badge"]');
      if (verdict === "unknown") {
        expect(badge, "unknown is plain text").toBeNull();
        expect(
          said[0]!.element.closest(".text-muted-foreground"),
        ).not.toBeNull();
      } else {
        const look: Record<Exclude<VerdictName, "unknown">, string> = {
          yes: "bg-success",
          partly: "border-input",
          no: "bg-secondary",
        };
        expect(badge, kind).not.toBeNull();
        expect([...badge!.classList]).toContain(
          look[verdict === "varies" ? "partly" : verdict],
        );
      }
      cleanup();
    }
  });

  it("a stored value is never shown in place of the wording", () => {
    const data = dataset(
      [searchCafe()],
      [
        searchMention(1, {
          wifi: "weekdays_only",
          laptop_policy: "weekends_no_laptops",
          seating: "very_limited",
        }),
      ],
    );
    const { wishes, results } = allResults(data, "wifi laptop seating");
    const { container, texts } = show("card", results[0]!, wishes);
    expect(texts).toEqual([
      "Limited Wi-Fi",
      "Laptops limited",
      "Very few seats",
    ]);
    expect(everythingIn(container)).not.toMatch(/weekdays|weekends|very_/);
  });

  it("two verdicts side by side do not run together as text", () => {
    const all = { quiet: "yes", outlets: "no", wifi: "partly" } as const;
    for (const kind of KINDS) {
      const { container, said } = show(kind, resultOf({}, all), [
        "quiet",
        "outlets",
        "wifi",
      ]);
      expect(said).toHaveLength(3);
      // Items of a list are apart already.
      if (said.every(({ element }) => element.closest("li") === null)) {
        expect(container.textContent).not.toMatch(
          /Quiet(?=No outlets)|No outlets(?=Limited)/,
        );
      }
      cleanup();
    }
  });
});

describe("criterion 5: the Work friendly badge", () => {
  it("is a success badge when work_friendly is true", () => {
    const { said } = show(
      "card",
      resultOf({ work_friendly: true }, { laptop: "yes" }),
    );
    const marks = said.filter(({ text }) => text === WORK_FRIENDLY);
    expect(marks).toHaveLength(1);
    const badge = marks[0]!.element.closest('[data-slot="badge"]');
    expect(badge?.classList.contains("bg-success")).toBe(true);
  });

  it.each([null, false])("is absent when work_friendly is %s", (work) => {
    for (const kind of KINDS) {
      const { container } = show(
        kind,
        resultOf({ work_friendly: work }, { laptop: "partly" }),
      );
      expect(container.textContent).not.toMatch(/work friendly|not set/i);
      cleanup();
    }
  });

  it("work_friendly false alone is said as No laptops, on a row too", () => {
    const data = dataset([searchCafe({ work_friendly: false })]);
    const { results } = allResults(data, "");
    expect(results[0]!.tier).toBe(3);
    expect(show("row", results[0]!).texts).toEqual(["No laptops"]);
    cleanup();
    const asked = allResults(data, "laptop quiet");
    expect(show("row", asked.results[0]!, asked.wishes).texts.sort()).toEqual([
      "No info on noise",
      "No laptops",
    ]);
  });
});

describe("a card with nothing known", () => {
  it("says so when no wish was asked", () => {
    expect(show("card", resultOf()).texts).toEqual([NO_DETAILS]);
  });

  it("does not say so when a wish was asked or something is known", () => {
    expect(show("card", resultOf(), ["quiet"]).texts).toEqual([
      "No info on noise",
    ]);
    cleanup();
    expect(show("card", resultOf({}, { quiet: "no" })).texts).toEqual(["Loud"]);
  });
});

describe("criterion 6: a row with no data, and null places", () => {
  it.each([
    [["quiet"], "No info on noise"],
    [["quiet", "outlets"], "No info on noise or outlets"],
    [["outlets", "quiet"], "No info on outlets or noise"],
    [["quiet", "outlets", "wifi"], "No info on noise, outlets or Wi-Fi"],
    [
      ["seating", "laptop", "wifi", "outlets", "quiet"],
      "No info on seating, laptops, Wi-Fi, outlets or noise",
    ],
  ] as Array<[Wish[], string]>)("asked for %j: %s", (wishes, line) => {
    const { said } = show("row", resultOf({}, {}, 3), wishes);
    expect(said.map(({ text }) => plainOr(text))).toEqual([line]);
    expect(said[0]!.element.closest(".text-muted-foreground")).not.toBeNull();
  });

  it("with no wish asked it shows only name, neighborhood and address", () => {
    const cafe = { name: "Weekends", address: "155 S 4th St" };
    const { container, texts } = show("row", resultOf(cafe, {}, 3));
    expect(texts).toEqual([]);
    expect(
      textRuns(container)
        .map(({ text }) => text)
        .join(" "),
    ).toBe("Weekends Williamsburg · 155 S 4th St");
  });

  it.each([
    ["8 SPRUCE ST", null, "8 SPRUCE ST"],
    [null, "Queens", "Queens"],
    [null, null, ""],
    ["", "Queens", "Queens"],
    ["8 SPRUCE ST", "", "8 SPRUCE ST"],
    ["1 TEST STREET", "Queens", "Queens · 1 TEST STREET"],
    ["1 TEST STREET", "Brooklyn", "Williamsburg · 1 TEST STREET"],
    [null, "Brooklyn", "Williamsburg"],
    ["   ", null, ""],
    ["   ", "Queens", "Queens"],
  ])("address %j and borough %j: only %j", (address, borough, shown) => {
    for (const kind of KINDS) {
      const { container, place } = show(kind, resultOf({ address, borough }));
      expect(place, kind).toBe(shown);
      expect(everythingIn(container)).not.toMatch(/\bnull\b|undefined/);
      cleanup();
    }
  });

  it("name, area and address do not run together as text", () => {
    for (const kind of KINDS) {
      const { container } = show(kind, resultOf());
      expect(container.textContent).not.toMatch(
        /TEST CAFEWilliamsburg|Williamsburg1 TEST/,
      );
      cleanup();
    }
  });
});

describe("criterion 7: name links", () => {
  it("the card's name is an h3 holding the link", () => {
    show("card", resultOf({ id: 611, name: "DEVOCION" }));
    const heading = screen.getByRole("heading", { level: 3, name: "DEVOCION" });
    const link = screen.getByRole("link", { name: "DEVOCION" });
    expect(heading.contains(link)).toBe(true);
    expect(link.getAttribute("href")).toBe("/cafes/611");
  });

  it.each(ODD_CAFES.map((cafe) => [cafe.id, cafe.name, cafe] as const))(
    "real cafe %i, %s, is unchanged",
    (_id, _name, cafe) => {
      for (const kind of KINDS) {
        expectAsSpecified(kind, resultOf(cafe), ["quiet"]);
        cleanup();
      }
    },
  );

  it.each([
    "<b>Bold</b> & Co",
    "&amp; already escaped",
    "مقهى القدس",
    "e\u0301clair 👩‍🍳",
    "null",
  ])("made-up name %j is unchanged", (name) => {
    for (const kind of KINDS) {
      const { links } = show(kind, resultOf({ name }));
      expect(links[0]!.textContent).toBe(name);
      expect(links[0]!.children).toHaveLength(0);
      cleanup();
    }
  });
});

describe("sweep: everything a card or row says is in the spec", () => {
  it.each(SEARCHES)("over the live sample, for %j", (q) => {
    const { wishes, places, results } = allResults(liveSample(), q);
    expect(new Set(results.map(({ tier }) => tier)).size).toBeGreaterThan(1);
    for (const result of results) {
      expectAsSpecified(kindOf(result), result, wishes, places);
      cleanup();
    }
  });
});

describe("criterion 8: verdicts only, no quotes, sources or creators", () => {
  it("a cafe with quotes, a source, a creator and a conflict", () => {
    const quote = "SECRET-QUOTE so loud you cannot think";
    const mention = (id: number, noise: string) => ({
      ...searchMention(1, { noise }),
      id,
      evidence: `${quote} ${id}`,
      attributes: {
        noise: { value: noise, evidence: quote, locator: { found: true } },
      },
    });
    const data: PublicDataset = {
      cafes: [searchCafe({ website: "https://secret-site.test/" })],
      mentions: [mention(1, "quiet"), mention(2, "loud")],
      documents: [
        {
          id: 10,
          source_type: "video",
          source_name: "SECRET-SOURCE",
          url: "https://secret-video.test/10",
          creator_id: 100,
          title: "SECRET-TITLE",
          published_at: null,
          account_handle: "SECRET-ACCOUNT",
          account_url: "https://secret-account.test/",
        },
      ],
      creators: [
        {
          id: 100,
          name: "SECRET-CREATOR",
          tiktok_handle: "secret-handle",
          instagram_handle: null,
          youtube_handle: null,
        },
      ],
    };
    const { wishes, results } = allResults(data, "quiet");
    for (const kind of KINDS) {
      const { container, texts } = show(kind, results[0]!, wishes);
      expect(texts).toEqual(["Reports vary on noise"]);
      expect(everythingIn(container)).not.toMatch(/secret/i);
      expect(everythingIn(container)).not.toMatch(/conflict/i);
      cleanup();
    }
  });

  it.each(SEARCHES)("sweep over the committed fixture, for %j", (q) => {
    const data = toPublicDataset(loadFixture());
    const priv = [
      ...data.mentions.flatMap((mention) => [
        mention.evidence,
        ...Object.values(mention.attributes).map(({ evidence }) => evidence),
      ]),
      ...data.documents.flatMap((doc) => [doc.source_name, doc.url, doc.title]),
      ...data.creators.flatMap((creator) => [
        creator.name,
        creator.tiktok_handle,
        creator.instagram_handle,
        creator.youtube_handle,
      ]),
    ].filter((text): text is string => (text ?? "").trim().length > 5);
    expect(priv.length).toBeGreaterThan(50);

    const { wishes, places, results } = allResults(data, q);
    expect(results.length).toBeGreaterThan(0);
    for (const result of results) {
      const { cafe } = result;
      const root = expectAsSpecified(kindOf(result), result, wishes, places);
      // The text is checked in full above; here also every attribute, apart
      // from the cafe's own name and address and the verdict wording.
      const own = [
        cafe.name,
        cafe.address,
        placeLine(cafe, places),
        ...WISHES.flatMap((wish) => Object.values(WORDING[wish])),
      ];
      const html = own.reduce<string>(
        (text, part) => (part ? text.replaceAll(part, " ") : text),
        everythingIn(root),
      );
      expect(priv.filter((text) => html.includes(text))).toEqual([]);
      cleanup();
    }
  });

  it("there is no photo, photo text, quote or table", () => {
    for (const kind of KINDS) {
      const { container } = show(
        kind,
        resultOf({ work_friendly: true }, { laptop: "yes" }),
        ["quiet"],
      );
      expect(
        container.querySelectorAll("img, picture, blockquote, q, table"),
      ).toHaveLength(0);
      expect(everythingIn(container)).not.toMatch(/photo/i);
      cleanup();
    }
  });
});

describe("criterion 10: look", () => {
  const LONG = ODD_CAFES[0]!;
  const FULL = {
    quiet: "yes",
    outlets: "no",
    wifi: "varies",
    laptop: "yes",
  } as const;

  it.each(KINDS)("a long name wraps on the %s", async (kind) => {
    const { container, links } = show(kind, resultOf(LONG));
    expect(await wraps(links[0]!, container)).toBe(true);
  });

  it("tier 1 is a Card; a row is ruled and is not a Card", () => {
    const card = show("card", resultOf()).container;
    expect(card.querySelectorAll('[data-slot="card"]')).toHaveLength(1);
    cleanup();
    const row = show("row", resultOf()).container;
    expect(row.querySelector('[data-slot="card"]')).toBeNull();
    const root = row.firstElementChild!;
    expect([...root.classList]).toEqual(
      expect.arrayContaining([expect.stringMatching(/^border-[tby]$/)]),
    );
  });

  it.each(KINDS)("every class of the %s exists in the theme", async (kind) => {
    const { container } = show(kind, resultOf({ work_friendly: true }, FULL), [
      "seating",
    ]);
    expect(await unknownClasses(container)).toEqual([]);
  });

  // Amended by task 332: "Show more" and the focus need a client component of
  // their own, so the rule is for what a search shows, not the whole folder.
  it("the components that show a search are server components", () => {
    for (const name of [
      "cafe-name-link",
      "result-card",
      "result-list",
      "result-row",
      "search-chips",
      "search-form",
      "search-notes",
      "verdicts",
    ]) {
      const file = `src/components/search/${name}.tsx`;
      expect(readWeb(file), file).not.toMatch(/["']use client["']/);
    }
  });

  it('DESIGN.md has "Search chips and results" in its component rules', () => {
    const rules = readWeb("DESIGN.md")
      .split(/^## /m)
      .find((part) => part.startsWith("Component rules"));
    expect(rules).toContain("Search chips and results");
  });
});
