// Tasks 401 to 403: the v2 mockups in web/design/v2-mockups/ and the option the
// owner picked. Reads committed files only: no network, no browser, no database.
// Everything runs once per entry of OPTIONS, so a new option is one more entry.
// "Criterion 1" to "15" are those of task 401; those of 402, 403 and 406 say so.
//
// Marks the spec names: data-option, data-screen, data-sample, data-facts,
// data-fact, data-extra. Readings chosen where it left room, because a test
// cannot tell a name from a neighborhood by itself:
// - data-field="name" and data-field="neighborhood" in each cafe row;
// - data-field="name|neighborhood|address|website|directions|close", one of
//   each, and one or more data-field="verdict", in the cafe sheet;
// - a timeline entry is an <li> inside data-extra="timeline", with
//   data-field="source" and data-field="account", a <time datetime>, the quote
//   in <blockquote> or <q>, and an <a href="#">.
// - data-sample="search" is the search input or an element around it.
// - A CSS rule is about the map when each of its selectors contains "map".
// - "Under 500 KB" is decimal, which also meets the binary reading. So is
//   "under 12 MB", counted over all of design/v2-mockups/.
// - data-sample="photo" is on an <img> of a local .svg file or an inline <svg>,
//   or on one element around it. The drawing has three shapes or more.
// - "Side by side" is one paragraph or one table row of the README.
//
// Not covered here: criterion 14 of task 401 and criterion 10 of task 402 (real
// browser). They are checked by hand.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import tailwind from "@tailwindcss/postcss";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { contrastRatio, isHex6, relativeLuminance } from "./helpers/contrast";
import { compileCss, fontFaces, fontFamilies } from "./helpers/design-css";
import {
  cssRefs,
  localPath,
  markdownLinks,
  markdownSection,
  pageRefs,
  parsePage,
  plain,
  shownMarkdown,
} from "./helpers/mood-board";
import {
  baseRef,
  git,
  gitStatus,
  lines,
  readWeb,
  walkWeb,
  webPath,
  webRoot,
} from "./helpers/repo";
import {
  allText,
  hasColourLiteral,
  hasStreetAddress,
  hue,
  imagesWithAlt,
  isAllCaps,
  looseColours,
  markdownBlocks,
  mentionsHours,
  MOCKUP_PAIRS,
  photoName,
  pngSize,
  realDate,
  sameName,
  shownScore,
  shapeCount,
  spokenName,
  standIns,
  strayTokens,
  textNodes,
  TOKENS,
  tokenSets,
  undefinedVars,
} from "./helpers/v2-mockups";

const FOLDER = "design/v2-mockups";

interface Option {
  id: string;
  /** Its name and the word for its accent, as the README gives them. */
  name: string;
  colour: RegExp;
  /** Hue of --primary in degrees, light and dark: [least, most]. */
  accent: readonly [number, number];
  /** False: no photo and no photo placeholder anywhere. */
  photos: boolean;
  /** True: also has the "extras" screens. */
  extras: boolean;
}

const OPTIONS: readonly Option[] = [
  {
    id: "a",
    name: "Quiet list",
    colour: /\bblue\b/i,
    accent: [195, 250],
    photos: false,
    extras: true,
  },
  {
    id: "b",
    name: "Floating cards",
    colour: /\bgreen\b/i,
    accent: [95, 165],
    photos: true,
    extras: false,
  },
  {
    id: "c",
    name: "Big map",
    colour: /\braspberry\b/i,
    accent: [320, 352],
    photos: true,
    extras: false,
  },
];

/**
 * The owner's answers: question 1 from the OWNER ANSWER line of task 403,
 * question 2 (`second`) from task 406. A later answer changes these tests.
 */
const PICK = {
  id: "b",
  date: "2026-12-29",
  words: "B Floating cards",
  second: {
    words: "Show score and summary",
    shown: { score: /\bscores?\b/i, summary: /\bsummar(?:y|ies)\b/i },
    hidden: {
      "mention counts": /\bmentions? counts?\b/i,
      quotes: /\bquotes?\b/i,
      sources: /\bsources?\b/i,
      timeline: /\btimeline\b/i,
    },
  },
};
const PICKED = OPTIONS.find(({ id }) => id === PICK.id)!;

const SCREENS = ["home", "search", "cafe"] as const;
const EXTRAS = ["extras-home", "extras-cafe"] as const;
const CHIPS = ["Wi-Fi", "Outlets", "Quiet", "Open now", "Near me"];
const FACTS = { wifi: "Wi-Fi", outlets: "Outlets", quiet: "Quiet" } as const;
const EXTRA_KINDS = [
  "score",
  "summary",
  "mention-count",
  "likes",
  "complaints",
  "timeline",
  "hours",
];

const PAGES = OPTIONS.flatMap((option) =>
  [...SCREENS, ...(option.extras ? EXTRAS : [])].map((screen) => ({
    option: option.id,
    screen,
    file: `${option.id}-${screen}.html`,
  })),
);
const NO_PHOTO = OPTIONS.filter(({ photos }) => !photos);
const WITH_PHOTO = OPTIONS.filter(({ photos }) => photos);
const WITH_EXTRAS = OPTIONS.filter(({ extras }) => extras);

const read = (file: string): string => readWeb(FOLDER, file);
const page = (file: string): Document => parsePage(read(file));
const optionCss = (id: string): string => read(`${id}.css`);
const isFile = (file: string): boolean =>
  existsSync(webPath(FOLDER, file)) && statSync(webPath(FOLDER, file)).isFile();
const folderFiles = (): string[] =>
  walkWeb(FOLDER).map((file) => file.slice(FOLDER.length + 1));

/** Files of the folder that git holds or would commit. */
const committed = (): string[] =>
  lines(
    git(
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      `web/${FOLDER}`,
    ),
  ).map((file) => file.slice(`web/${FOLDER}/`.length));

const all = (root: ParentNode, selector: string): Element[] => [
  ...root.querySelectorAll(selector),
];
const sample = (root: ParentNode, kind: string): Element[] =>
  all(root, `[data-sample="${kind}"]`);

function only(root: ParentNode, selector: string): Element {
  const found = all(root, selector);
  expect(found, `exactly one ${selector}`).toHaveLength(1);
  return found[0]!;
}

const field = (root: ParentNode, name: string): string =>
  plain(only(root, `[data-field="${name}"]`).textContent);

const words = (value: string | null): string[] =>
  plain(value)
    .split(" ")
    .filter((word) => word !== "");

interface Row {
  element: Element;
  name: string;
  neighborhood: string;
  facts: string[];
}

function rowsOf(root: ParentNode): Row[] {
  return sample(root, "cafe-row").map((element) => {
    expect(element.hasAttribute("data-facts"), "data-facts on a row").toBe(
      true,
    );
    return {
      element,
      name: field(element, "name"),
      neighborhood: field(element, "neighborhood"),
      facts: words(element.getAttribute("data-facts")),
    };
  });
}

const chipLabel = (chip: Element): string =>
  spokenName(chip).replace(/[\u2010\u2011]/g, "-");
const pressed = (root: ParentNode): string[] =>
  sample(root, "chip")
    .filter((chip) => chip.getAttribute("aria-pressed") === "true")
    .map(chipLabel);

function searchInput(root: ParentNode): Element {
  const box = only(root, '[data-sample="search"]');
  return box.localName === "input" ? box : only(box, "input");
}

const dataset = JSON.parse(readWeb("fixtures/dataset.json")) as {
  cafes: Array<{ name: string; address: string }>;
  creators: Array<Record<string, unknown>>;
};

/** Names of the made-up cafes a page shows in its rows and its sheet. */
const namesOn = (html: Document): string[] =>
  all(
    html,
    '[data-sample="cafe-row"] [data-field="name"], [data-sample="cafe-sheet"] [data-field="name"]',
  ).map((element) => plain(element.textContent));

describe("criterion 1: the HTML files", () => {
  it("the folder holds the expected HTML files and no others", () => {
    expect(folderFiles().filter((file) => /\.html?$/i.test(file))).toEqual(
      PAGES.map(({ file }) => file).sort(),
    );
  });

  it.each(PAGES)(
    "$file names its option and screen, fits a phone and has no script",
    ({ file, option, screen }) => {
      const source = read(file);
      const html = parsePage(source);
      expect(source.trimStart()).toMatch(/^<!doctype html>/i);
      expect(html.body.getAttribute("data-option")).toBe(option);
      expect(html.body.getAttribute("data-screen")).toBe(screen);
      expect(
        html.querySelector('meta[name="viewport"]')?.getAttribute("content"),
      ).toMatch(/width=device-width/);
      expect(html.querySelector('meta[charset="utf-8" i]')).not.toBeNull();
      expect(source).not.toMatch(/<script|\son[a-z]+\s*=\s*["']|javascript:/i);
    },
  );
});

describe("criterion 2: map, search box, chips and rows", () => {
  it.each(PAGES)("$file has one drawn map", ({ file, option }) => {
    const map = only(page(file), '[data-sample="map"]');
    const css = `${read("shared.css")}\n${optionCss(option)}`;
    const drawn =
      map.querySelector("svg") !== null ||
      pageRefs(page(file)).some((ref) => /\.svg\b/i.test(ref)) ||
      cssRefs(css).some((ref) => /\.svg\b/i.test(ref));
    expect(drawn, "inline SVG or a local SVG file").toBe(true);
  });

  // Later SVG shapes cover earlier ones, so a label drawn first gets cut off.
  it.each(PAGES)("$file draws the park and water before any label", (entry) => {
    const map = only(page(entry.file), '[data-sample="map"]');
    const drawn = all(map, "text, .park, .water");
    const labels = drawn.filter((el) => el.localName === "text");
    expect(all(map, ".park").length).toBeGreaterThan(0);
    expect(all(map, "text.street").length).toBeGreaterThan(0);
    expect(
      drawn
        .slice(drawn.indexOf(only(map, ".park")))
        .filter((el) => el.localName === "text").length,
      "labels after the park",
    ).toBe(labels.length);
    expect(drawn.slice(-labels.length)).toEqual(labels);
  });

  it.each(OPTIONS)("$id puts each cafe's pin in one place", ({ id }) => {
    const places = new Map<string, Set<string>>();
    for (const { file } of PAGES.filter(({ option }) => option === id)) {
      for (const pin of all(page(file), '[data-sample="map"] .pin')) {
        const name = plain(pin.querySelector("text")?.textContent);
        const at = pin.parentElement?.getAttribute("transform") ?? "";
        if (name) places.set(name, (places.get(name) ?? new Set()).add(at));
      }
    }
    expect(places.size).toBeGreaterThan(0);
    expect(
      [...places].filter(([, at]) => at.size > 1).map(([name]) => name),
    ).toEqual([]);
  });

  it.each(PAGES.filter(({ screen }) => screen.endsWith("home")))(
    "$file names every pin",
    ({ file }) => {
      const pins = all(page(file), '[data-sample="map"] .pin');
      expect(pins).toHaveLength(rowsOf(page(file)).length);
      expect(
        pins.filter((pin) => !plain(pin.querySelector("text")?.textContent)),
      ).toEqual([]);
    },
  );

  const LISTS = PAGES.filter(({ screen }) => !screen.endsWith("cafe"));

  it.each(LISTS)("$file has a search box, the five chips and rows", (entry) => {
    const html = page(entry.file);
    expect(["text", "search", null]).toContain(
      searchInput(html).getAttribute("type"),
    );
    const chips = sample(html, "chip");
    expect(chips.map(chipLabel)).toEqual(CHIPS);
    for (const chip of chips) {
      expect([null, "true", "false"]).toContain(
        chip.getAttribute("aria-pressed"),
      );
    }
    expect(rowsOf(html).length).toBeGreaterThan(0);
  });

  it.each(OPTIONS)("$id-home has no chip on and nothing typed", ({ id }) => {
    const html = page(`${id}-home.html`);
    expect(pressed(html)).toEqual([]);
    expect(plain(searchInput(html).getAttribute("value"))).toBe("");
  });

  it.each(OPTIONS)(
    "$id-search has words typed, two or more chips on, and only rows that match",
    ({ id }) => {
      const html = page(`${id}-search.html`);
      expect(plain(searchInput(html).getAttribute("value"))).not.toBe("");
      const on = pressed(html);
      expect(on.length).toBeGreaterThanOrEqual(2);
      const wanted = Object.entries(FACTS)
        .filter(([, label]) => on.includes(label))
        .map(([fact]) => fact);
      const rows = rowsOf(html);
      expect(rows.length).toBeGreaterThan(0);
      expect(
        rows
          .filter(({ facts }) => wanted.some((fact) => !facts.includes(fact)))
          .map(({ name }) => name),
      ).toEqual([]);
    },
  );

  it.each(OPTIONS)(
    "$id shows the same cafes on every screen, with the same facts",
    ({ id }) => {
      const key = ({ name, neighborhood, facts }: Row): string =>
        [name, neighborhood, ...[...facts].sort()].join("|");
      const home = rowsOf(page(`${id}-home.html`));
      const known = home.map(key);
      const others = LISTS.filter(({ option }) => option === id).flatMap(
        ({ file }) => rowsOf(page(file)),
      );
      expect(others.map(key).filter((row) => !known.includes(row))).toEqual([]);
      const cafes = home.map((row) => `${row.name}|${row.neighborhood}`);
      for (const { file } of PAGES.filter(
        ({ option, screen }) => option === id && screen.endsWith("cafe"),
      )) {
        const sheet = only(page(file), '[data-sample="cafe-sheet"]');
        expect(cafes).toContain(
          `${field(sheet, "name")}|${field(sheet, "neighborhood")}`,
        );
      }
    },
  );
});

describe("criterion 3: rows and their icons", () => {
  it.each(OPTIONS)(
    "$id-home has 6 or more cafes, two without facts, one with a long name",
    ({ id }) => {
      const rows = rowsOf(page(`${id}-home.html`));
      expect(rows.length).toBeGreaterThanOrEqual(6);
      expect(new Set(rows.map(({ name }) => sameName(name))).size).toBe(
        rows.length,
      );
      expect(
        rows.filter(({ facts }) => facts.length === 0).length,
      ).toBeGreaterThanOrEqual(2);
      expect(
        Math.max(...rows.map(({ name }) => [...name].length)),
      ).toBeGreaterThanOrEqual(35);
    },
  );

  it.each(PAGES)(
    "$file: each row's icons are exactly its data-facts, each with a name",
    ({ file }) => {
      for (const { element, name, neighborhood, facts } of rowsOf(page(file))) {
        expect(name).not.toBe("");
        expect(neighborhood, name).not.toBe("");
        const icons = all(element, "[data-fact]");
        expect(
          icons.map((icon) => icon.getAttribute("data-fact")).sort(),
          name,
        ).toEqual([...facts].sort());
        for (const icon of icons) {
          const fact = icon.getAttribute("data-fact") ?? "";
          expect(Object.keys(FACTS), name).toContain(fact);
          const label = FACTS[fact as keyof typeof FACTS];
          expect(
            spokenName(icon)
              .replace(/[\u2010\u2011]/g, "-")
              .toLowerCase(),
            `${name}: text name of the ${fact} icon`,
          ).toContain(label.toLowerCase());
        }
      }
    },
  );
});

describe("criterion 4: what rows and files do not say", () => {
  it.each(PAGES)("$file has no street address in a row", ({ file }) => {
    const html = page(file);
    const texts = rowsOf(html).flatMap(({ element }) => textNodes(element));
    expect(texts.filter(hasStreetAddress)).toEqual([]);
    expect(
      all(html, '[data-sample="cafe-row"] [data-field="address"]'),
    ).toEqual([]);
  });

  it.each(PAGES)(
    '$file has no "No info on" and no cafe name in capitals',
    ({ file, option }) => {
      const source = read(file);
      expect(plain(source)).not.toMatch(/no info on/i);
      const html = parsePage(source);
      const names = namesOn(html);
      expect(names.length).toBeGreaterThan(0);
      expect(names.filter(isAllCaps)).toEqual([]);
      const text = allText(html.body);
      expect(names.filter((name) => text.includes(name.toUpperCase()))).toEqual(
        [],
      );

      // Nor does CSS draw one that way.
      const shouting: string[] = [];
      postcss
        .parse(`${read("shared.css")}\n${optionCss(option)}`)
        .walkDecls(/^(?:text-transform|font-variant(?:-caps)?)$/i, (rule) => {
          if (!/uppercase|small-caps/i.test(rule.value)) return;
          const { parent } = rule;
          if (parent?.type !== "rule") return;
          for (const selector of (parent as postcss.Rule).selectors) {
            const bare = selector.replace(/::[\w-]+/g, "");
            if (
              all(html, '[data-field="name"]').some(
                (name) => name.closest(bare) !== null,
              )
            ) {
              shouting.push(selector);
            }
          }
        });
      expect(shouting).toEqual([]);
    },
  );

  it.each(PAGES)("$file: sweep, no real cafe of the dataset", ({ file }) => {
    const real = new Set(dataset.cafes.map(({ name }) => sameName(name)));
    expect(real.size).toBeGreaterThan(40);
    const html = page(file);
    expect(namesOn(html).length).toBeGreaterThan(0);
    // Every text, so that a pin's label counts too.
    expect(
      [...namesOn(html), ...textNodes(html.body)].filter((text) =>
        real.has(sameName(text)),
      ),
    ).toEqual([]);
  });

  it.each(PAGES)('$file: every link is href="#"', ({ file }) => {
    expect(
      all(page(file), "a")
        .map((link) => link.getAttribute("href"))
        .filter((href) => href !== "#"),
    ).toEqual([]);
  });
});

describe("criterion 5: the cafe sheet", () => {
  const SHEETS = PAGES.filter(({ screen }) => screen.endsWith("cafe"));

  it.each(SHEETS)("$file has one sheet with all its parts", ({ file }) => {
    const sheet = only(page(file), '[data-sample="cafe-sheet"]');
    expect(field(sheet, "name")).not.toBe("");
    expect(field(sheet, "neighborhood")).not.toBe("");
    expect(hasStreetAddress(field(sheet, "address"))).toBe(true);
    const verdicts = all(sheet, '[data-field="verdict"]').map((verdict) =>
      plain(verdict.textContent),
    );
    expect(verdicts.length).toBeGreaterThan(0);
    expect(verdicts).not.toContain("");
    for (const name of ["website", "directions"]) {
      const link = only(sheet, `[data-field="${name}"]`);
      expect(link.localName, name).toBe("a");
      expect(spokenName(link).toLowerCase(), name).toContain(name);
    }
    const close = only(sheet, '[data-field="close"]');
    expect(["button", "a"]).toContain(close.localName);
    expect(spokenName(close)).toMatch(/\bclose\b/i);
  });

  it.each(OPTIONS)("$id-cafe says nothing about hours", ({ id }) => {
    const sheet = only(
      page(`${id}-cafe.html`),
      '[data-sample="cafe-sheet"]',
    ).cloneNode(true) as Element;
    // The close control says "Close"; nothing else may.
    all(sheet, '[data-field="close"]').forEach((close) => close.remove());
    expect(mentionsHours(allText(sheet)), allText(sheet)).toBe(false);
  });
});

describe("criterion 6: no photo in an option without photos", () => {
  it.each(PAGES.filter(({ option }) => NO_PHOTO.some((o) => o.id === option)))(
    "$file has no photo and no placeholder",
    ({ file }) => {
      const source = read(file);
      expect(
        all(
          parsePage(source),
          'img, picture, video, image, object, embed, [data-sample="photo"]',
        ),
      ).toEqual([]);
      expect(source).not.toMatch(/photo/i);
    },
  );

  it.each(NO_PHOTO)("nor have the stylesheets of $id", ({ id }) => {
    for (const file of ["shared.css", `${id}.css`]) {
      const css = read(file);
      expect(css, file).not.toMatch(/photo/i);
      expect(
        cssRefs(css).filter((ref) =>
          /\.(?:jpe?g|png|webp|avif|gif)\b/i.test(ref),
        ),
      ).toEqual([]);
    }
  });
});

describe("criterion 7: the extras", () => {
  it.each(PAGES.filter(({ screen }) => !screen.startsWith("extras")))(
    "$file has none",
    ({ file }) => {
      expect(all(page(file), "[data-extra]")).toEqual([]);
    },
  );

  const extra = (root: ParentNode, kind: string): Element[] =>
    all(root, `[data-extra="${kind}"]`);

  it.each(WITH_EXTRAS)("$id uses the known kinds only", ({ id }) => {
    for (const screen of EXTRAS) {
      const kinds = all(page(`${id}-${screen}.html`), "[data-extra]").map(
        (element) => element.getAttribute("data-extra"),
      );
      expect(kinds.length).toBeGreaterThan(0);
      expect(kinds.filter((kind) => !EXTRA_KINDS.includes(kind!))).toEqual([]);
    }
  });

  it.each(WITH_EXTRAS)(
    "$id-extras-home: a full row, and a row without a score that shows nothing",
    ({ id }) => {
      const rows = rowsOf(page(`${id}-extras-home.html`));
      const scored = rows.filter(
        ({ element }) => extra(element, "score").length > 0,
      );
      for (const { element, name } of scored) {
        const text = plain(only(element, '[data-extra="score"]').textContent);
        expect(shownScore(text), `${name}: score "${text}"`).not.toBeNull();
      }
      const full = scored.filter(
        ({ element }) =>
          extra(element, "summary").some(
            (summary) => words(summary.textContent).length >= 3,
          ) &&
          extra(element, "mention-count").some((count) =>
            /(?<![\d.,-])[1-9]\d*(?![\d.])/.test(plain(count.textContent)),
          ),
      );
      expect(full.length, "rows with all three").toBeGreaterThan(0);

      const unscored = rows.filter((row) => !scored.includes(row));
      expect(unscored.length, "rows without a score").toBeGreaterThan(0);
      for (const { element, name } of unscored) {
        const stand = textNodes(element).filter((text) =>
          /^(?:0|[-\u2010-\u2015\u2212?]+|n\/?a|(?:0|[-\u2010-\u2015])\s*\/\s*10|no score.*|not (?:yet )?(?:scored|rated))$/i.test(
            text,
          ),
        );
        expect(stand, name).toEqual([]);
        // An empty mark is a gap.
        expect(
          all(element, "[data-extra]").filter(
            (mark) => plain(mark.textContent) === "",
          ),
          name,
        ).toEqual([]);
      }
    },
  );

  it.each(WITH_EXTRAS)("$id-extras-cafe: everything but the timeline", (o) => {
    const sheet = only(
      page(`${o.id}-extras-cafe.html`),
      '[data-sample="cafe-sheet"]',
    );
    const text = (kind: string): string =>
      plain(only(sheet, `[data-extra="${kind}"]`).textContent);
    expect(shownScore(text("score")), text("score")).not.toBeNull();
    expect(words(text("summary")).length).toBeGreaterThanOrEqual(3);
    expect(text("likes")).not.toBe("");
    expect(text("complaints")).not.toBe("");
    expect(text("complaints")).not.toBe(text("likes"));
    expect(mentionsHours(text("hours")), text("hours")).toBe(true);
    // "How many mentions are positive."
    expect(textNodes(sheet).join(" ")).toMatch(
      /\d[^.]{0,40}\bpositive\b|\bpositive\b[^.]{0,40}\d/i,
    );
  });

  it.each(WITH_EXTRAS)(
    "$id-extras-cafe: 3 or more whole timeline entries, newest first",
    ({ id }) => {
      const sheet = only(
        page(`${id}-extras-cafe.html`),
        '[data-sample="cafe-sheet"]',
      );
      const entries = all(only(sheet, '[data-extra="timeline"]'), "li");
      expect(entries.length).toBeGreaterThanOrEqual(3);
      const dates = entries.map((entry) => {
        expect(field(entry, "source")).not.toBe("");
        expect(field(entry, "account")).not.toBe("");
        expect(plain(only(entry, "blockquote, q").textContent)).not.toBe("");
        expect(spokenName(only(entry, 'a[href="#"]'))).not.toBe("");
        const time = only(entry, "time[datetime]");
        expect(plain(time.textContent)).not.toBe("");
        const value = realDate(time.getAttribute("datetime"));
        expect(value, time.outerHTML).not.toBeNull();
        return value!;
      });
      expect(dates).toEqual([...dates].sort((one, other) => other - one));
      expect(Math.max(...dates)).toBeLessThanOrEqual(Date.now());
    },
  );

  it.each(WITH_EXTRAS)("$id: sweep, no account is a real creator", ({ id }) => {
    const real = new Set(
      dataset.creators
        .flatMap((creator) => [
          creator["name"],
          creator["tiktok_handle"],
          creator["instagram_handle"],
          creator["youtube_handle"],
        ])
        .filter((name) => typeof name === "string")
        .map((name) => sameName(name).replace(/^@/, "")),
    );
    expect(real.size).toBeGreaterThan(0);
    const accounts = all(
      page(`${id}-extras-cafe.html`),
      '[data-field="account"]',
    ).map((account) => plain(account.textContent));
    expect(accounts.length).toBeGreaterThan(0);
    expect(
      accounts.filter((name) => real.has(sameName(name).replace(/^@/, ""))),
    ).toEqual([]);
  });
});

describe("criterion 8: tokens and contrast", () => {
  const SETS = OPTIONS.flatMap((option) =>
    (["light", "dark"] as const).map((theme) => ({ ...option, theme })),
  );

  it.each(SETS)("$id $theme defines the 14 tokens as hex", (entry) => {
    const set = tokenSets(optionCss(entry.id))[entry.theme];
    expect(
      TOKENS.filter((token) => !isHex6(set.get(token) ?? "")).map(
        (token) => `${token}: ${set.get(token) ?? "missing"}`,
      ),
    ).toEqual([]);
  });

  it.each(SETS)("$id $theme meets every contrast pair", (entry) => {
    const set = tokenSets(optionCss(entry.id))[entry.theme];
    const low = MOCKUP_PAIRS.flatMap(([front, back, least]) => {
      const one = set.get(front) ?? "";
      const other = set.get(back) ?? "";
      if (!isHex6(one) || !isHex6(other)) {
        return [`${front} on ${back}: not two 6-digit hex colours`];
      }
      const ratio = contrastRatio(one, other);
      return ratio >= least
        ? []
        : [`${front} on ${back}: ${ratio.toFixed(3)}, needs ${least}`];
    });
    expect(low).toEqual([]);
  });

  it.each(SETS)("$id $theme has the option's accent hue", (entry) => {
    const primary =
      tokenSets(optionCss(entry.id))[entry.theme].get("--primary") ?? "";
    expect(isHex6(primary), primary).toBe(true);
    expect(hue(primary)).toBeGreaterThanOrEqual(entry.accent[0]);
    expect(hue(primary)).toBeLessThanOrEqual(entry.accent[1]);
  });

  it.each(OPTIONS)("$id: dark is dark and light is light", ({ id }) => {
    const { light, dark } = tokenSets(optionCss(id));
    for (const token of ["--background", "--card", "--map-land"]) {
      expect(relativeLuminance(dark.get(token) ?? ""), token).toBeLessThan(
        relativeLuminance(light.get(token) ?? ""),
      );
    }
  });

  it.each(OPTIONS)("$id: no colour is set in one theme only", ({ id }) => {
    const { light, dark } = tokenSets(optionCss(id));
    const colours = (set: Map<string, string>): string[] =>
      [...set]
        .filter(([, value]) => hasColourLiteral(value))
        .map(([name]) => name)
        .sort();
    expect(colours(light).length).toBeGreaterThan(0);
    expect(colours(dark)).toEqual(colours(light));
  });

  it.each(OPTIONS)("$id: nothing else sets a token", ({ id }) => {
    expect(strayTokens(optionCss(id))).toEqual([]);
    const shared = tokenSets(read("shared.css"));
    expect(
      TOKENS.filter(
        (token) => shared.light.has(token) || shared.dark.has(token),
      ),
    ).toEqual([]);
    expect(strayTokens(read("shared.css"))).toEqual([]);
  });

  it.each(OPTIONS)("$id defines every variable shared.css uses", ({ id }) => {
    expect(undefinedVars(read("shared.css"), optionCss(id))).toEqual([]);
    expect(undefinedVars(optionCss(id), read("shared.css"))).toEqual([]);
  });
});

describe("criterion 9: colours come from tokens", () => {
  it.each(["shared.css", ...OPTIONS.map(({ id }) => `${id}.css`)])(
    "%s",
    (file) => {
      expect(looseColours(read(file))).toEqual([]);
    },
  );

  it.each(PAGES)("$file spells no colour out outside the map", ({ file }) => {
    const html = page(file);
    const found = all(html, "style").flatMap((style) =>
      looseColours(style.textContent ?? ""),
    );
    for (const element of all(html.body, "*")) {
      if (element.closest('[data-sample="map"]') !== null) continue;
      // Nor does the drawing that stands for a photo take its colours from
      // the interface. Option A has none.
      if (
        element.closest("svg") !== null &&
        element.closest('[data-sample="photo"]') !== null
      ) {
        continue;
      }
      found.push(...looseColours(`x{${element.getAttribute("style") ?? ""}}`));
      for (const name of ["fill", "stroke", "color", "bgcolor"]) {
        const value = element.getAttribute(name) ?? "";
        if (hasColourLiteral(value)) found.push(`${name}="${value}"`);
      }
    }
    expect(found).toEqual([]);
  });
});

describe("criterion 10: only local files, and the font", () => {
  const missing = (refs: string[], from = ""): string[] => {
    const files = committed();
    return refs
      .filter((ref) => !ref.startsWith("#"))
      .filter((ref) => {
        const file = localPath(ref, from);
        return file === null || !isFile(file) || !files.includes(file);
      });
  };

  it.each(PAGES)("$file loads files of the folder only", ({ file, option }) => {
    const html = page(file);
    expect(missing(pageRefs(html))).toEqual([]);
    expect(all(html, 'base, iframe, meta[http-equiv="refresh" i]')).toEqual([]);
    const sheets = all(html, 'link[rel~="stylesheet"]').map((link) =>
      localPath(link.getAttribute("href") ?? ""),
    );
    expect(sheets.sort()).toEqual([`${option}.css`, "shared.css"].sort());
  });

  it("so do the stylesheets and SVG files", () => {
    read("shared.css");
    for (const file of folderFiles()) {
      const from = path.posix.dirname(file).replace(/^\.$/, "");
      if (file.endsWith(".css")) {
        expect(missing(cssRefs(read(file)), from), file).toEqual([]);
      }
      if (file.endsWith(".svg")) {
        expect(missing(pageRefs(page(file)), from), file).toEqual([]);
        expect(read(file), file).not.toMatch(/<script/i);
      }
    }
  });

  const cssFiles = ["shared.css", ...OPTIONS.map(({ id }) => `${id}.css`)];
  const faces = () => cssFiles.flatMap((file) => fontFaces(read(file)));

  it("Inter is the only font, each file a real woff2 in fonts/", () => {
    expect(faces().length).toBeGreaterThan(0);
    const used = faces().flatMap(({ family, urls }) => {
      expect(family).toMatch(/^Inter(?: Variable)?$/);
      expect(urls.length).toBeGreaterThan(0);
      return urls.map((url) => localPath(url) ?? url);
    });
    for (const file of used) {
      expect(file).toMatch(/^fonts\/.+\.woff2$/);
      const bytes = readFileSync(webPath(FOLDER, file));
      expect(bytes.toString("latin1", 0, 4), file).toBe("wOF2");
      expect(bytes.readUInt32BE(8), `length of ${file}`).toBe(bytes.length);
    }
    expect(
      folderFiles().filter(
        (file) => /\.(?:woff2?|ttf|otf)$/i.test(file) && !used.includes(file),
      ),
      "font files nothing uses",
    ).toEqual([]);
  });

  it("the OFL text of Inter is beside it", () => {
    const texts = folderFiles().filter((file) =>
      /^fonts\/[^/]+(?:\.(?:txt|md)|licen[cs]e|ofl)$/i.test(file),
    );
    expect(
      texts.some(
        (file) =>
          /SIL OPEN FONT LICENSE/i.test(read(file)) &&
          /\bInter\b/.test(read(file)),
      ),
    ).toBe(true);
  });

  it("the font stack starts with the system font, then Inter, no serif", () => {
    const stacks: string[][] = [];
    for (const file of cssFiles) {
      postcss.parse(read(file)).walkDecls((declaration) => {
        const { parent, value } = declaration;
        if (parent?.type === "atrule") return;
        if (/-apple-system|\bserif\b|\bGeorgia\b/i.test(value)) {
          stacks.push(fontFamilies(value));
        }
      });
    }
    expect(stacks.length).toBeGreaterThan(0);
    for (const stack of stacks) {
      expect(stack.slice(0, 2)).toEqual([
        "-apple-system",
        "BlinkMacSystemFont",
      ]);
      expect(stack.some((name) => /^Inter(?: Variable)?$/.test(name))).toBe(
        true,
      );
      expect(stack.filter((name) => /^(?:serif|georgia)$/i.test(name))).toEqual(
        [],
      );
    }
  });
});

const SCREENSHOTS = PAGES.flatMap(({ option, screen }) =>
  [390, 1440].flatMap((width) =>
    (screen.startsWith("extras") ? ["light"] : ["light", "dark"]).map(
      (theme) => ({
        file: `screenshots/${option}-${screen}-${width}-${theme}.png`,
        width: width === 390 ? 780 : 1440,
        height: width === 390 ? 1688 : 900,
      }),
    ),
  ),
);

describe("criterion 11: the screenshots", () => {
  it("the folder holds exactly the expected files, all different", () => {
    const files = folderFiles().filter((file) =>
      file.startsWith("screenshots/"),
    );
    expect(files).toEqual(SCREENSHOTS.map(({ file }) => file).sort());
    const contents = files.map((file) =>
      readFileSync(webPath(FOLDER, file)).toString("base64"),
    );
    expect(new Set(contents).size).toBe(files.length);
  });

  it.each(SCREENSHOTS)(
    "$file is a PNG of $width x $height under 500 KB",
    ({ file, width, height }) => {
      expect(isFile(file), `web/${FOLDER}/${file} exists`).toBe(true);
      const png = readFileSync(webPath(FOLDER, file));
      expect(pngSize(png)).toEqual({ width, height });
      expect(png.length).toBeLessThan(500_000);
    },
  );
});

describe("criterion 12: README.md", () => {
  const readme = (): string => shownMarkdown(read("README.md"));

  it("shows every screenshot, each image with alternative text", () => {
    const images = imagesWithAlt(read("README.md"));
    const shown = images.map(({ src }) => localPath(src));
    expect(
      SCREENSHOTS.map(({ file }) => file).filter(
        (file) => !shown.includes(file),
      ),
    ).toEqual([]);
    expect(images.filter(({ alt }) => alt === "")).toEqual([]);
  });

  it("every image and relative link is a file git would commit", () => {
    const files = committed();
    const refs = [
      ...imagesWithAlt(read("README.md")).map(({ src }) => src),
      ...markdownLinks(readme())
        .map(({ url }) => url)
        .filter((url) => !/^(?:https:\/\/|#)/.test(url))
        // Links out of the folder, such as the brief, are resolved below.
        .filter((url) => !url.startsWith("../")),
    ];
    expect(refs.length).toBeGreaterThan(0);
    expect(
      refs.filter((ref) => {
        const file = localPath(ref);
        return (
          file === null ||
          !files.some((name) => name === file || name.startsWith(`${file}/`))
        );
      }),
    ).toEqual([]);
    const outside = markdownLinks(readme())
      .map(({ url }) => url.replace(/[?#].*$/, ""))
      .filter((url) => url.startsWith("../"));
    expect(outside.filter((url) => !existsSync(webPath(FOLDER, url)))).toEqual(
      [],
    );
  });

  it("says the cafes are made up, and explains the fonts and the images", () => {
    const text = plain(readme());
    expect(text).toMatch(
      /\bcafes?\b[^.]*\b(?:made[- ]up|invented|fictional)\b|\b(?:made[- ]up|invented|fictional)\b[^.]*\bcafes?\b/i,
    );
    expect(text).toMatch(/\bInter\b/);
    expect(text).toMatch(/\bSF Pro\b|\bSan Francisco\b|\bApple\b|\biPhone\b/);
    expect(text).toMatch(/\bdrawn\b|\bdrawings?\b/i);
    expect(text).toMatch(/for developers/i);
  });
});

describe("task 402, criterion 2: the same cafes in every option", () => {
  const OTHERS = OPTIONS.slice(1);
  const facts = (root: ParentNode): string[] =>
    rowsOf(root).map((row) =>
      [row.name, row.neighborhood, ...[...row.facts].sort()].join("|"),
    );

  it("there are three options", () => {
    expect(OPTIONS.map(({ id }) => id)).toEqual(["a", "b", "c"]);
  });

  it.each(OTHERS)("$id-home has the rows of a-home, in order", ({ id }) => {
    expect(facts(page(`${id}-home.html`))).toEqual(facts(page("a-home.html")));
  });

  // The spec: "the cafes, facts and words are the same as in option A".
  it.each(OTHERS)("$id-search is the search of a-search", ({ id }) => {
    const [one, other] = [page("a-search.html"), page(`${id}-search.html`)];
    expect(plain(searchInput(other).getAttribute("value"))).toBe(
      plain(searchInput(one).getAttribute("value")),
    );
    expect(pressed(other)).toEqual(pressed(one));
    expect(facts(other)).toEqual(facts(one));
  });

  it.each(OTHERS)("$id-cafe shows the cafe of a-cafe", ({ id }) => {
    const shown = (option: string) => {
      const sheet = only(
        page(`${option}-cafe.html`),
        '[data-sample="cafe-sheet"]',
      );
      return {
        name: field(sheet, "name"),
        neighborhood: field(sheet, "neighborhood"),
        address: field(sheet, "address"),
        verdicts: all(sheet, '[data-field="verdict"]').map((verdict) =>
          textNodes(verdict).join(" "),
        ),
      };
    };
    expect(shown(id)).toEqual(shown("a"));
  });

  it("c-cafe keeps the list of c-home beside the sheet", () => {
    const html = page("c-cafe.html");
    expect(facts(html)).toEqual(facts(page("c-home.html")));
    const sheet = only(html, '[data-sample="cafe-sheet"]');
    expect(rowsOf(sheet)).toEqual([]);
  });
});

describe("task 402, criterion 3: three accents, one set of names", () => {
  it.each(["light", "dark"] as const)("%s", (theme) => {
    const sets = OPTIONS.map(({ id }) => tokenSets(optionCss(id))[theme]);
    const accents = sets.map((set) => set.get("--primary")?.toLowerCase());
    expect(accents).not.toContain(undefined);
    expect(new Set(accents).size).toBe(OPTIONS.length);
    const names = sets.map((set) =>
      [...set]
        .filter(([, value]) => hasColourLiteral(value))
        .map(([name]) => name)
        .sort(),
    );
    for (const list of names) expect(list).toEqual(names[0]);
  });
});

describe("task 402, criterion 4: photos and named pins", () => {
  const photosIn = (root: ParentNode): Element[] => sample(root, "photo");
  const withPhoto = (file: string): string[] =>
    rowsOf(page(file))
      .filter(({ element }) => photosIn(element).length > 0)
      .map(({ name }) => name);

  it("b-home has two or more rows with one photo, two or more without", () => {
    const rows = rowsOf(page("b-home.html"));
    const counts = rows.map(({ element }) => photosIn(element).length);
    expect(Math.max(...counts)).toBe(1);
    expect(counts.filter((count) => count === 1).length).toBeGreaterThan(1);
    expect(counts.filter((count) => count === 0).length).toBeGreaterThan(1);
  });

  it.each(["b-home.html", "b-search.html"])(
    "%s: nothing stands in for a missing photo",
    (file) => {
      const rows = rowsOf(page(file));
      expect(rows.length).toBeGreaterThan(0);
      const icons = ({ element }: Row): number =>
        all(element, "svg").filter(
          (svg) => svg.closest('[data-fact], [data-sample="photo"]') === null,
        ).length;
      const usual = Math.min(...rows.map(icons));
      for (const row of rows) {
        if (photosIn(row.element).length > 0) continue;
        expect(standIns(row.element), row.name).toEqual([]);
        expect(icons(row), `${row.name}: extra drawings`).toBe(usual);
      }
    },
  );

  it("a cafe of option B has its photo on every screen, or on none", () => {
    const home = withPhoto("b-home.html");
    const found = rowsOf(page("b-search.html")).map(({ name }) => name);
    expect(withPhoto("b-search.html")).toEqual(
      found.filter((name) => home.includes(name)),
    );
    const sheet = only(page("b-cafe.html"), '[data-sample="cafe-sheet"]');
    expect(home).toContain(field(sheet, "name"));
  });

  it.each(WITH_PHOTO)("$id-cafe has one photo in its sheet, named", (entry) => {
    const sheet = only(
      page(`${entry.id}-cafe.html`),
      '[data-sample="cafe-sheet"]',
    );
    const photos = photosIn(sheet);
    expect(photos).toHaveLength(1);
    expect(photoName(photos[0]!)).not.toBe("");
  });

  it.each(["home", "search", "cafe"])("c-%s has no photo in a row", (name) => {
    expect(rowsOf(page(`c-${name}.html`)).length).toBeGreaterThan(0);
    expect(withPhoto(`c-${name}.html`)).toEqual([]);
  });

  it.each(PAGES.filter(({ option }) => option !== "a"))(
    "$file: every picture is marked, and is a drawing",
    ({ file }) => {
      const html = page(file);
      expect(all(html, "video, canvas, object, embed, svg image")).toEqual([]);
      expect(
        all(html, "img, picture").filter(
          (picture) => picture.closest('[data-sample="photo"]') === null,
        ),
        "pictures without the mark",
      ).toEqual([]);
      for (const image of all(html, "img")) {
        expect(image.hasAttribute("alt"), image.outerHTML).toBe(true);
      }
      for (const photo of photosIn(html)) {
        expect(photo.closest('[data-sample="map"]')).toBeNull();
        const drawings = [photo, ...all(photo, "*")].filter((element) =>
          ["svg", "img"].includes(element.localName),
        );
        expect(drawings, photo.outerHTML.slice(0, 200)).toHaveLength(1);
        const drawing = drawings[0]!;
        let svg = drawing;
        if (drawing.localName === "img") {
          const source = localPath(drawing.getAttribute("src") ?? "") ?? "";
          expect(source).toMatch(/\.svg$/i);
          svg = only(page(source), "body > svg");
          expect(all(svg, "image, foreignObject")).toEqual([]);
        }
        // One grey rectangle is a placeholder, not a drawing.
        expect(shapeCount(svg)).toBeGreaterThanOrEqual(3);
      }
    },
  );

  it("the folder holds no photograph, and no drawing nothing uses", () => {
    const files = folderFiles();
    expect(
      files.filter(
        (file) =>
          /\.(?:jpe?g|png|webp|avif|gif|bmp|tiff?|heic)$/i.test(file) &&
          !file.startsWith("screenshots/"),
      ),
    ).toEqual([]);
    const used = [
      ...PAGES.flatMap(({ file }) =>
        pageRefs(page(file)).map((ref) => localPath(ref)),
      ),
      ...files
        .filter((file) => file.endsWith(".css"))
        .flatMap((file) =>
          cssRefs(read(file)).map((ref) =>
            localPath(ref, path.posix.dirname(file).replace(/^\.$/, "")),
          ),
        ),
    ];
    expect(
      files.filter((file) => /\.svg$/i.test(file) && !used.includes(file)),
    ).toEqual([]);
  });

  it.each(OPTIONS)("$id-home: each pin names another cafe of the list", (o) => {
    const html = page(`${o.id}-home.html`);
    const names = rowsOf(html).map(({ name }) => ` ${sameName(name)} `);
    // A pin may shorten the name: "Little Lantern".
    const cafes = all(html, '[data-sample="map"] .pin').map((pin) => {
      const label = sameName(pin.querySelector("text")?.textContent ?? "");
      return label === ""
        ? -1
        : names.findIndex((name) => name.includes(` ${label} `));
    });
    expect(cafes).not.toContain(-1);
    expect(new Set(cafes).size).toBe(cafes.length);
    expect(cafes.length).toBeGreaterThanOrEqual(4);
  });
});

describe("task 402, criterion 6: 40 images in under 12 MB", () => {
  it("40 are expected, and the folder stays small", () => {
    expect(SCREENSHOTS).toHaveLength(40);
    const files = folderFiles();
    expect(files.filter((file) => file.endsWith(".png"))).toHaveLength(40);
    const size = files.reduce(
      (sum, file) => sum + statSync(webPath(FOLDER, file)).size,
      0,
    );
    expect(size).toBeLessThan(12_000_000);
  });
});

const DECISION = /^#+\s+Decision needed\s*$/i;
const ANSWER = /^#+\s+The owner['\u2019]s answer\s*$/i;
const PENDING = /^##\s+Pending: redesign v2\s*$/;
const heading = ({ id, name }: Option): RegExp =>
  new RegExp(`^#+\\s.*\\b${id.toUpperCase()}\\b.*\\b${name}\\b`, "i");

describe("task 402, criteria 7 to 9: the README the owner answers", () => {
  const readme = (): string => shownMarkdown(read("README.md"));
  const section = (title: RegExp): string => {
    const found = markdownSection(read("README.md"), title);
    expect(found, `a heading like ${title}`).not.toBeNull();
    return found ?? "";
  };
  const images = (markdown: string): string[] =>
    imagesWithAlt(markdown).map(({ src }) => localPath(src) ?? src);
  /** What comes before the first option. */
  const intro = (): string => {
    const rows = readme().split("\n");
    const end = rows.findIndex((row) => heading(OPTIONS[0]!).test(row));
    expect(end, "the heading of option A").toBeGreaterThan(-1);
    return rows.slice(0, end).join("\n");
  };
  it.each(OPTIONS)(
    "7: option $id has a section with its accent and its 12 images",
    (option) => {
      const text = section(heading(option));
      expect(plain(text)).toMatch(option.colour);
      const wanted = SCREENSHOTS.map(({ file }) => file).filter(
        (file) =>
          file.startsWith(`screenshots/${option.id}-`) &&
          !file.includes("-extras-"),
      );
      expect(wanted).toHaveLength(12);
      expect(wanted.filter((file) => !images(text).includes(file))).toEqual([]);
    },
  );

  it("7: the three phone homes stand side by side before the options", () => {
    const wanted = OPTIONS.map(
      ({ id }) => `screenshots/${id}-home-390-light.png`,
    );
    const together = markdownBlocks(intro())
      .flatMap((block) =>
        block.trimStart().startsWith("|") ? block.split("\n") : [block],
      )
      .map(images);
    expect(together).toContainEqual(wanted);
  });

  it("7: they stay side by side on a phone, and the text names them", () => {
    const start = markdownSection(
      read("README.md"),
      /^#+\s+The three side by side\s*$/i,
    );
    const widths = [...(start ?? "").matchAll(/<img\b[^>]*\bwidth="([^"]*)"/g)];
    // Shares of the page: fixed widths stack on a phone.
    expect(widths.map((match) => match[1])).toEqual(["32%", "32%", "32%"]);
    expect(plain(start ?? "").replaceAll("*", "")).toMatch(
      /left to right: A \(blue\), B \(green\), C \(raspberry\)/i,
    );
  });

  it("8: the start already asks for one letter", () => {
    expect(plain(intro())).toMatch(/reply with one letter: A, B or C\b/i);
  });

  it("7: the extras have their own section, on option A's look", () => {
    const text = section(/^#+\s+Score, summary and mentions\s*$/i);
    const wanted = SCREENSHOTS.map(({ file }) => file).filter((file) =>
      file.includes("-extras-"),
    );
    expect(wanted).toHaveLength(4);
    expect(wanted.filter((file) => !images(text).includes(file))).toEqual([]);
    expect(plain(text)).toMatch(/\boption A\b/i);
  });

  it("8: both questions, each followed by its recommendation", () => {
    const text = section(DECISION);
    const first = text.search(
      /which option[^?]*\bA\b[^?]*\bB\b[^?]*\bC\b[^?]*\?/i,
    );
    const second = text.search(
      /\bscore\b[^?]*\bsummary\b[^?]*\bmentions\b[^?]*\?/i,
    );
    expect(first, "question 1").toBeGreaterThan(-1);
    expect(second, "question 2").toBeGreaterThan(first);
    // Blocks, because a line inside a paragraph is no line on GitHub.
    const advice = (part: string): string[] =>
      markdownBlocks(part).filter((block) => /^Recommendation:/.test(block));
    const one = advice(text.slice(0, second));
    const two = advice(text.slice(second));
    expect(one).toHaveLength(1);
    expect(two).toHaveLength(1);
    expect(one[0]).toMatch(/^Recommendation:\s*(?:option )?A\b/);
    expect(two[0]).toMatch(/^Recommendation:\s*yes\b/i);
    // Advice, not a decision.
    expect([...one, ...two].join(" ")).not.toMatch(
      /\b(?:decided|decision|chosen|chose|approved|agreed|confirmed|settled|we will|going with)\b/i,
    );
  });

  it("8: a mix, one letter, what the brief says, what can wait", () => {
    const text = plain(section(DECISION));
    expect(text).toMatch(/\bmix\b/i);
    expect(text).toMatch(/\b[ABC] with\b[^.?]*\b[ABC]\b/);
    expect(text).toMatch(
      /\b(?:one|single)[- ]letter\b[^.]*\benough\b|\benough\b[^.]*\b(?:one|single)[- ]letter\b/i,
    );
    expect(text).toMatch(/\b(?:question 2|second question)\b[^.]*\bwait\b/i);
    expect(text).toMatch(/verdict only/i);
    expect(text).toMatch(/\brequest(?:s|ed)?\b/i);
  });

  // Task 403 recorded the answer: what it says is checked further down.
  it("8: the owner's answer comes after the questions, once", () => {
    const rows = readme().split("\n");
    const asked = rows.findIndex((row) => DECISION.test(row));
    const answered = rows.findIndex((row) => ANSWER.test(row));
    expect(asked).toBeGreaterThan(-1);
    expect(answered).toBeGreaterThan(asked);
    expect(rows.filter((row) => DECISION.test(row))).toHaveLength(1);
    expect(rows.filter((row) => ANSWER.test(row))).toHaveLength(1);
  });

  it("8: nothing still says B and C are to come", () => {
    expect(plain(readme())).not.toMatch(
      /still to come|\bso far\b|nothing needs an\s+answer/i,
    );
  });

  it("9: made-up cafes, drawn photos and the font", () => {
    const text = plain(readme());
    const near = (one: string, other: string): RegExp =>
      new RegExp(
        `\\b${one}\\b[^.]*\\b${other}\\b|\\b${other}\\b[^.]*\\b${one}\\b`,
        "i",
      );
    expect(plain(intro())).toMatch(
      near("cafes?", "(?:made[- ]up|invented|fictional)"),
    );
    expect(plain(intro())).toMatch(near("photos?", "(?:drawn|drawings?)"));
    expect(text).toMatch(
      /\bInter\b.{0,200}\b(?:Apple|iPhone|Mac)\b|\b(?:Apple|iPhone|Mac)\b.{0,200}\bInter\b/,
    );
  });

  it("the start says what real cafes have today", () => {
    const text = plain(intro());
    expect(text).toMatch(/\bmost\b[^.]*\bcafes\b[^.]*\bfacts?\b/i);
    expect(text).toMatch(/\b(?:none|no|not one)\b[^.]*\bhours\b/i);
    expect(text).toMatch(/\b(?:none|no|not one)\b[^.]*\bphotos?\b/i);
  });
});

/** --primary of an option's stylesheet, light then dark. */
const accentOf = (id: string): string[] => {
  const sets = tokenSets(optionCss(id));
  return [sets.light, sets.dark].map((set) =>
    (set.get("--primary") ?? "").toLowerCase(),
  );
};

/** What is wrong with the pick as a text gives it; nothing when it is right. */
function pickProblems(text: string): string[] {
  const problems: string[] = [];
  const letter = PICKED.id.toUpperCase();
  if (
    !new RegExp(`\\b${letter}\\b[^\\p{L}\\p{N}]*${PICKED.name}`, "u").test(text)
  ) {
    problems.push("option");
  }
  if (!PICKED.colour.test(text)) problems.push("accent");
  const dates = text.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
  if (dates.length === 0 || dates.some((date) => date !== PICK.date)) {
    problems.push("date");
  }
  const other = OPTIONS.filter(({ id }) => id !== PICKED.id).some(
    ({ id, name, colour }) =>
      colour.test(text) ||
      new RegExp(`\\b${name}\\b|\\boption ${id}\\b`, "i").test(text),
  );
  if (other) problems.push("another option");
  // "No mix" may be said; a mix may not.
  if (/\bmix/i.test(text.replace(/\b(?:no|not a|without a) mix\b/gi, ""))) {
    problems.push("mix");
  }
  return problems;
}

/**
 * What is wrong with the record of question 2. It is one line that quotes the
 * owner and then says yes or no per thing, each part between semicolons, full
 * stops or "but" having one of the two: "score and summary yes; quotes no", or
 * "The public side shows the score. It does not show quotes."
 */
function secondProblems(section: string, blocks: string[]): string[] {
  const { words, shown, hidden } = PICK.second;
  const problems: string[] = [];
  // The raw text too: not in an HTML comment either.
  const open =
    /\bnot (?:yet )?(?:been )?answered\b|\bunanswered\b|\bundecided\b|\bnot decided\b/i;
  if ([plain(section), ...blocks].some((text) => open.test(text))) {
    problems.push("question 2: still open");
  }
  const topics = [...Object.values(shown), ...Object.values(hidden)];
  const about = blocks.filter(
    (block) =>
      /\bquestion \(?2\b|\bsecond question\b|\bmentions?\b/i.test(block) ||
      topics.some((topic) => topic.test(block)),
  );
  const line = about[0] ?? "";
  if (about.length !== 1 || !/\bquestion 2\b/i.test(line)) {
    problems.push("question 2: one line");
  }
  const quotes = [...line.matchAll(/["\u201c]([^"\u201d]*)["\u201d]/g)];
  if (quotes.length !== 1 || quotes[0]?.[1]?.replace(/[.,;]$/, "") !== words) {
    problems.push("question 2: owner's words");
  }

  // Neither the label, which names what was asked, nor the quote is a verdict.
  const parts = line
    .replace(/\bquestion 2\b(?:\s*\([^)]*\))?/i, "")
    .replace(/["\u201c][^"\u201d]*["\u201d]/g, "")
    .split(/[.;]|\bbut\b|(?<=\b(?:yes|no)),|,\s*(?=(?:not|no to)\b)/i)
    .map((part) => {
      const rest = part.replace(
        /(?:\bnot|n['\u2019]t|\bnever)\s+(?:be\s+)?(?:show(?:n|s)?|visible)\b/gi,
        "no",
      );
      return {
        part,
        yes: /\b(?:yes|show(?:n|s)?|visible)\b/i.test(rest),
        no: /\b(?:no|not|never|none|neither|nor|without|hidden|owner area)\b|n['\u2019]t\b/i.test(
          rest,
        ),
      };
    });
  const check = (name: string, topic: RegExp, wanted: boolean): void => {
    const said = parts.filter(({ part }) => topic.test(part));
    if (
      said.length === 0 ||
      said.some(({ yes, no }) => yes !== wanted || no === wanted)
    ) {
      problems.push(`question 2: ${name}`);
    }
  };
  for (const [name, topic] of Object.entries(shown)) check(name, topic, true);
  for (const [name, topic] of Object.entries(hidden)) check(name, topic, false);
  // A yes to "mentions" or "everything", or a bare yes or no to it all.
  if (
    parts.some(
      ({ part, yes }) =>
        (yes && /\b(?:mentions?|everything)\b/i.test(part)) ||
        /^[^\p{L}\p{N}]*(?:yes|no)[^\p{L}\p{N}]*$/iu.test(part),
    )
  ) {
    problems.push("question 2: contradiction");
  }
  return problems;
}

/** What is wrong with "The owner's answer" of the README. */
function answerProblems(section: string): string[] {
  const blocks = markdownBlocks(section).map(plain);
  const problems: string[] = [];
  const status = blocks.filter((block) => /^Status:/i.test(block));
  if (
    status.length !== 1 ||
    !/^Status: picked by the owner\b/.test(status[0] ?? "")
  ) {
    problems.push("status");
  }
  const quoted = new RegExp(`["\u201c]${PICK.words}[.,]?["\u201d]`);
  if (!blocks.some((block) => quoted.test(block) || block === PICK.words)) {
    problems.push("owner's words");
  }
  // The quote is not also the option's letter and name.
  const said = blocks
    .filter((block) => block !== PICK.words)
    .join("\n")
    .replace(quoted, "");
  problems.push(...pickProblems(said));

  // Two values, each belonging to the theme named in the same place:
  // "light #x, dark #y", "#x (light), #y (dark)", or "light and dark: #x, #y".
  const withHex = blocks.filter((block) => /#[0-9a-f]{3}/i.test(block));
  const hexes = withHex.join("\n").match(/#[0-9a-f]+\b/gi) ?? [];
  const themes = withHex.join("\n").match(/\b(?:light|dark)\b/gi) ?? [];
  const order = [...new Set(themes.map((theme) => theme.toLowerCase()))];
  const [light, dark] = accentOf(PICKED.id);
  const wanted = order[0] === "dark" ? [dark, light] : [light, dark];
  if (
    order.length !== 2 ||
    hexes.map((hex) => hex.toLowerCase()).join() !== wanted.join()
  ) {
    problems.push("hex");
  }

  problems.push(...secondProblems(section, blocks));
  return problems;
}

/** What is wrong with "Pending: redesign v2" of DESIGN.md. */
function pendingProblems(section: string): string[] {
  const text = plain(section.replace(/[*`]/g, ""));
  const problems = pickProblems(text);
  if (/#[0-9a-f]{3,8}\b/i.test(section)) problems.push("hex");
  const links = markdownLinks(section).map(({ url }) => localPath(url));
  if (!links.some((file) => file !== null && file.startsWith(FOLDER))) {
    problems.push("link");
  }
  if (links.some((file) => file === null || !existsSync(webPath(file)))) {
    problems.push("broken link");
  }
  const keeps = text
    .split(/(?<=[.;])\s/)
    .some((part) => /\bMorning paper\b/i.test(part) && /\buntil\b/i.test(part));
  if (!keeps) problems.push("Morning paper until then");
  if (!/\bapp\b/i.test(text)) problems.push("the app");
  if (!/\bopportunity 125\b/i.test(text)) problems.push("opportunity 125");
  return problems;
}

describe("task 403: the owner's pick is recorded", () => {
  const answer = (): string => markdownSection(read("README.md"), ANSWER) ?? "";

  it("criteria 2 and 3, and 1 of task 406: README.md records the pick, its accent and the answer to question 2", () => {
    expect(answerProblems(answer())).toEqual([]);
  });

  it("criterion 4: nothing in README.md still waits for the owner's pick", () => {
    // The raw file: not in an HTML comment either.
    const rows = read("README.md").split("\n");
    expect(rows.filter((row) => /waiting for the owner/i.test(row))).toEqual(
      [],
    );
  });

  it("criterion 5: DESIGN.md has the pending section, after its first 15 lines", () => {
    const design = readWeb("DESIGN.md");
    const rows = design.split(/\r?\n/);
    const found = rows.flatMap((row, index) =>
      PENDING.test(row) ? [index] : [],
    );
    expect(found, "one heading ## Pending: redesign v2").toHaveLength(1);
    expect(found[0]).toBeGreaterThanOrEqual(15);
    expect(pendingProblems(markdownSection(design, PENDING) ?? "")).toEqual([]);
  });

  // Only in the change that records the pick: later tasks change files freely.
  const base = baseRef();
  const fork = lines(git("merge-base", base ?? "", "HEAD"))[0] ?? "";
  const before = (file: string): string => git("show", `${fork}:${file}`) ?? "";
  const isNew =
    base !== null &&
    (git("show", `${base}:web/${FOLDER}/README.md`) ?? "").includes(
      "Status: waiting for the owner",
    );

  it.skipIf(!isNew)(
    "criterion 4: the questions and options are as asked",
    () => {
      const old = before(`web/${FOLDER}/README.md`);
      for (const title of [...OPTIONS.map(heading), DECISION]) {
        const asked = markdownSection(old, title);
        expect(asked, String(title)).not.toBeNull();
        expect(markdownSection(read("README.md"), title)).toBe(asked);
      }
    },
  );

  it.skipIf(!isNew)("criterion 5: the rest of DESIGN.md is as it was", () => {
    const rows = readWeb("DESIGN.md").split("\n");
    const start = rows.findIndex((row) => PENDING.test(row));
    const length = rows.slice(start + 1).findIndex((row) => /^##? /.test(row));
    const rest =
      start === -1
        ? rows
        : [
            ...rows.slice(0, start),
            ...(length === -1 ? [] : rows.slice(start + 1 + length)),
          ];
    expect(rest.join("\n").trimEnd()).toBe(before("web/DESIGN.md").trimEnd());
  });

  it.skipIf(!isNew)("criteria 6 and 7: only the three files change", () => {
    const changed = git("diff", "--name-only", "--no-renames", fork);
    const added = git("ls-files", "--others", "--exclude-standard");
    expect(changed).not.toBeNull();
    expect(added).not.toBeNull();
    const allowed = [
      `web/${FOLDER}/README.md`,
      "web/DESIGN.md",
      "web/tests/v2-mockups.test.ts",
    ];
    expect(
      [...lines(changed), ...lines(added)].filter(
        (file) => !allowed.includes(file),
      ),
    ).toEqual([]);
  });
});

// The checks above decide whether a record is right, so they are tried on right
// and wrong ones. The hex values come from the real stylesheets.
describe("task 403: the checks of the record", () => {
  const [light, dark] = accentOf("b") as [string, string];
  const [blue] = accentOf("a") as [string, string];
  const good = [
    "Status: picked by the owner",
    "",
    "- Date: 2026-12-29",
    '- Option: **B, "Floating cards"**, no mix',
    `- Accent: its own green, \`${light}\` in light and \`${dark}\` in dark`,
    '- The owner\'s words: "B Floating cards"',
    '- Question 2 (score, summary and mentions): "Show score and summary":',
    "  score and summary yes; mention counts, quotes, sources and timeline no",
  ].join("\n");
  const swap = (text: string, from: string, to: string): string => {
    expect(text).toContain(from);
    return text.replace(from, () => to);
  };

  it.each([
    ["as a list", good],
    ["with Windows line ends", good.replaceAll("\n", "\r\n")],
    ["with hex in capitals", good.replace(light, light.toUpperCase())],
    ["with curly quotes", good.replace(/"([^"]*)"/g, "\u201c$1\u201d")],
    [
      "with the theme after the value",
      good.replace(
        /Accent:.*/,
        `Accent: green, ${light} (light), ${dark} (dark)`,
      ),
    ],
    [
      "with dark first",
      good.replace(/Accent:.*/, `Accent: green, dark ${dark}, light ${light}`),
    ],
    [
      "with question 2 in sentences",
      good.replace(
        /score and summary yes;.*/,
        "the public side shows the 1-10 score and the summary. It does not show mention counts, quotes, sources or the mentions timeline; those stay in the owner area (`/admin`).",
      ),
    ],
    [
      "with question 2 thing by thing",
      good.replace(
        /score and summary yes;.*/,
        "score: yes, summary: yes, mention counts: no, quotes: no, sources: no, timeline: no",
      ),
    ],
  ])("a right answer passes %s", (_label, text) => {
    expect(answerProblems(text)).toEqual([]);
  });

  it.each([
    ["status", "picked by the owner", "waiting for the owner"],
    ["status", "picked by the owner", "not picked by the owner"],
    ["status", "Status: picked", "<!-- Status: picked -->"],
    ["date", "2026-12-29", "29 December"],
    ["date", "2026-12-29", "2026-12-28"],
    ["option", 'B, "Floating cards"', "B"],
    ["option", 'B, "Floating cards"', '"Floating cards"'],
    ["another option", 'B, "Floating cards"', 'A, "Quiet list"'],
    ["another option", "its own green", "green, not the blue of A,"],
    ["mix", "no mix", "a mix with A"],
    ["accent", "its own green", "its own colour"],
    ["hex", light, dark],
    ["hex", light, blue],
    ["hex", light, light.slice(0, 4)],
    ["hex", `\`${light}\` in light and `, ""],
    ["hex", "in light and", "in dark and"],
    ["owner's words", '"B Floating cards"', "B Floating cards, it seems"],
  ])("an answer with a wrong %s fails: %j as %j", (problem, from, to) => {
    expect(answerProblems(swap(good, from, to))).toContain(problem);
  });

  const verdicts =
    "score and summary yes; mention counts, quotes, sources and timeline no";
  const said = `"Show score and summary":\n  ${verdicts}`;

  // Criterion 2 of task 406.
  it.each([
    ["still open", said, "not answered yet"],
    ["still open", said, "not **answered**\n  yet"],
    ["still open", said, `${said}, though not answered yet`],
    ["still open", said, `${said}\n\n<!-- not answered yet -->`],
    ["one line", said, `${said}\n- Question 2: ${said}`],
    ["one line", said, `${said}\n- Quotes: yes`],
    ["one line", "- Question 2 (score, summary and mentions): ", "- "],
    ["owner's words", '"Show score and summary"', "Show score and summary"],
    ["owner's words", '"Show score and summary"', '"Show the summary"'],
    [
      "owner's words",
      '"Show score and summary"',
      '"Show score and summary too"',
    ],
    [
      "owner's words",
      '"Show score and summary"',
      `"Don't show score and summary"`,
    ],
    ["score", said, ""],
    ["score", said, "yes"],
    ["score", verdicts, ""],
    ["score", "score and summary yes", "summary yes"],
    ["score", "score and summary yes", "summary yes, score no"],
    ["score", "score and summary yes", "score and summary no"],
    ["summary", "score and summary yes", "score yes"],
    ["summary", "score and summary yes", "score yes; summary no"],
    ["summary", "score and summary yes", "score and summary yes and no"],
    ["mention counts", "mention counts, ", ""],
    ["mention counts", "mention counts, ", "mention counts yes; "],
    ["quotes", "quotes, ", ""],
    ["quotes", "timeline no", "timeline no; quotes yes"],
    ["sources", "sources and ", ""],
    ["sources", "timeline no", "timeline no; sources are shown"],
    ["timeline", " and timeline", ""],
    ["timeline", "timeline no", "timeline yes"],
    ["timeline", "timeline no", "timeline no. The timeline is shown"],
    ["contradiction", "timeline no", "timeline no; mentions yes"],
    ["contradiction", "timeline no", "timeline no; everything yes"],
    ["contradiction", "score and summary yes", "no; score and summary yes"],
  ])(
    "criterion 2 of task 406: question 2 with a wrong %s fails: %j as %j",
    (problem, from, to) => {
      expect(answerProblems(swap(good, from, to))).toContain(
        `question 2: ${problem}`,
      );
    },
  );

  it.each(["", " \n\u200b\n", "Status: waiting for the owner"])(
    "an answer that is not filled in fails: %j",
    (text) => {
      expect(answerProblems(text)).toEqual(
        expect.arrayContaining(["status", "option", "date", "hex"]),
      );
    },
  );

  const pending = [
    'On 2026-12-29 the owner picked option B, "Floating cards", with its green',
    "accent, from the [v2 mockups](design/v2-mockups/). This document and the app",
    'still describe "Morning paper" until redesign step 2 (opportunity 125)',
    "replaces them.",
  ].join("\n");

  it("a right pending section passes", () => {
    expect(pendingProblems(pending)).toEqual([]);
  });

  it.each([
    ["date", "2026-12-29", "Tuesday"],
    ["option", "B,", "C,"],
    ["accent", "green", "own"],
    ["another option", "green", "raspberry"],
    ["hex", "green", `green (${light})`],
    ["hex", "green", "green (#fff)"],
    ["link", "(design/v2-mockups/)", "(design/mood-board/)"],
    ["link", "[v2 mockups](design/v2-mockups/)", "v2 mockups"],
    ["broken link", "design/v2-mockups/", "design/v2-mockups/none.md"],
    ["Morning paper until then", "until", "after"],
    ["opportunity 125", "opportunity 125", "later"],
  ])(
    "a pending section with a wrong %s fails: %j as %j",
    (problem, from, to) => {
      expect(pendingProblems(swap(pending, from, to))).toContain(problem);
    },
  );
});

describe("criterion 13: the app's CSS does not pick up mockup classes", () => {
  const GLOBALS = "src/app/globals.css";

  /** What the app's build makes of a globals.css in the given `web/`. */
  async function build(root: string): Promise<string> {
    const from = path.join(root, GLOBALS);
    // The plugin has its own copy of postcss, so its types do not match.
    const plugin = tailwind({ base: root }) as unknown as postcss.Plugin;
    const result = await postcss([plugin]).process(readFileSync(from, "utf8"), {
      from,
    });
    return result.css;
  }

  it("globals.css leaves design/ out, right after its import", () => {
    expect(readWeb(GLOBALS)).toMatch(
      /^@import "tailwindcss";\s*@source not "\.\.\/\.\.\/design";$/m,
    );
  });

  it("a probe in design/ gives no rule, the same probe in src/ does", async () => {
    // In a copy, so that no other test meets the probe. The class names are
    // joined here, or Tailwind would find them in this file.
    const probe = (size: number): string => ["mt-[", size, "px]"].join("");
    const root = mkdtempSync(path.join(tmpdir(), "v2-mockups-"));
    try {
      for (const folder of ["src/app", FOLDER]) {
        mkdirSync(path.join(root, folder), { recursive: true });
      }
      symlinkSync(webPath("node_modules"), path.join(root, "node_modules"));
      writeFileSync(path.join(root, GLOBALS), readWeb(GLOBALS));
      const html = (size: number): string =>
        `<!doctype html><p class="${probe(size)}">x</p>`;
      writeFileSync(path.join(root, FOLDER, "probe.html"), html(4321));
      writeFileSync(path.join(root, "design/probe.html"), html(4322));
      writeFileSync(path.join(root, "src/app/probe.html"), html(4323));
      const css = await build(root);
      expect(css).toContain("4323px");
      expect(css).not.toContain("4321px");
      expect(css).not.toContain("4322px");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it("sweep: no class found only in the mockups has a rule", async () => {
    const classes = new Set(
      PAGES.flatMap(({ file }) =>
        all(page(file), "[class]").flatMap((element) => [...element.classList]),
      ),
    );
    expect(classes.size).toBeGreaterThan(0);
    const elsewhere = [...walkWeb("src"), ...walkWeb("tests"), "README.md"]
      .filter((file) => /\.(?:[cm]?[jt]sx?|css|md|json)$/.test(file))
      .map((file) => readWeb(file))
      .join("\n");
    const alone = [...classes].filter((name) => !elsewhere.includes(name));
    const globals = readWeb(GLOBALS);
    const selectors = (css: string): Set<string> => {
      const found = new Set<string>();
      postcss.parse(css).walkRules((rule) => {
        for (const selector of rule.selectors) found.add(selector);
      });
      return found;
    };
    // The rules Tailwind would write for these names, were it to see them.
    const plainRules = selectors(await compileCss(globals, []));
    const wouldBe = [...selectors(await compileCss(globals, alone))].filter(
      (selector) => !plainRules.has(selector),
    );
    const app = selectors(await build(webRoot));
    expect(wouldBe.filter((selector) => app.has(selector))).toEqual([]);
  }, 30_000);
});

describe("criterion 15, and 11 of task 402: the rest of the app", () => {
  // Only while options B and C are new: later tasks change web/src freely.
  const base = baseRef();
  const isNew =
    base !== null &&
    gitStatus("cat-file", "-e", `${base}:web/${FOLDER}/b-home.html`) !== 0;

  it.skipIf(!isNew)("no file of the app or test of its look changes", () => {
    const fork = lines(git("merge-base", base ?? "", "HEAD"))[0];
    if (fork === undefined) throw new Error("No common commit with main");
    const app = [
      "web/package.json",
      "web/package-lock.json",
      "web/DESIGN.md",
      "web/src",
    ];
    const changed = git("diff", "--name-only", fork, "--", ...app);
    expect(changed).not.toBeNull();
    const added = git(
      "ls-files",
      "--others",
      "--exclude-standard",
      "--",
      ...app,
    );
    const tests = git(
      "diff",
      "--name-only",
      "--no-renames",
      "--diff-filter=a",
      fork,
      "--",
      "web/tests",
    );
    expect([...lines(changed), ...lines(added)]).toEqual([]);
    expect(
      lines(tests).filter(
        (file) => !/^web\/tests\/(?:helpers\/)?v2-mockups\./.test(file),
      ),
    ).toEqual([]);
  });

  it("web/README.md lists design/v2-mockups/ in its folder table", () => {
    expect(readWeb("README.md")).toMatch(
      /^\|[^|\n]*design\/v2-mockups\/[^|\n]*\|/m,
    );
  });
});

// The readers above decide what passes, so they are tested on awkward input.
describe("the readers used by these tests", () => {
  it("tokenSets reads :root and the dark query only, last value first", () => {
    const css = `:root { --a: #111111; --a: #222222; /* --b: #000000; */ }
      @media (prefers-color-scheme: dark) { :root { --a: #333333 }
        .x { --a: #444444 } }
      @media (prefers-color-scheme: light) { :root { --a: #555555 } }
      @media print { :root { --a: #666666 } }
      :root .y, :root[data-x] { --a: #777777 }`;
    const { light, dark } = tokenSets(css);
    expect([...light]).toEqual([["--a", "#222222"]]);
    expect([...dark]).toEqual([["--a", "#333333"]]);
    expect(tokenSets("").light.size).toBe(0);
  });

  it("strayTokens finds a token set anywhere else", () => {
    expect(
      strayTokens(`:root { --card: #ffffff } .x { --card: #000000; --y: 1px }
        @media (min-width: 9px) { :root { --ring: #000000 } }`),
    ).toEqual(["--card: #000000", "--ring: #000000"]);
  });

  it.each([
    ["color: var(--a)", true],
    ["color: var( --a ) !important", true],
    ["color: currentcolor", true],
    ["border-color: transparent var(--a)", true],
    ["border-color: transparent red", false],
    ["color: var(--a, #fff)", false],
    ["color: #FFF", false],
    ["color: white", false],
    ["color: canvastext", false],
    ["background-color: rgb(0 0 0 / 50%)", false],
    ["background-color: color-mix(in srgb, var(--a) 50%, transparent)", false],
    ["background: color-mix(in srgb, var(--white) 50%, transparent)", true],
    ["background: url(#red) no-repeat", true],
    ["background: White", false],
    ["border: 1px solid #0003", false],
    ["border-bottom: 1px solid var(--border)", true],
    ["fill: none", true],
    ["fill: oklch(0.5 0.1 20)", false],
    ["--mine: #ff0000", false],
    ["--shadow-1: 0 1px 2px rgb(0 0 0 / 10%)", true],
    ["box-shadow: 0 1px 2px rgb(0 0 0 / 10%)", true],
    ["white-space: nowrap", true],
  ])("looseColours accepts %j: %s", (declaration, fine) => {
    expect(looseColours(`.x { ${declaration} }`)).toHaveLength(fine ? 0 : 1);
    expect(looseColours(`.map-x, .map { ${declaration} }`)).toEqual([]);
    expect(looseColours(`.map, .x { ${declaration} }`)).toHaveLength(
      fine ? 0 : 1,
    );
  });

  it("undefinedVars finds a variable nobody sets", () => {
    const css = ".x { color: var(--a); margin: var( --b ); top: var(--c) }";
    expect(undefinedVars(css, ":root { --a: 1; } .x { --c: 2 }")).toEqual([
      "--b",
    ]);
  });

  it.each([
    ["#ff0000", 0],
    ["#00ff00", 120],
    ["#0000ff", 240],
    ["#ff0080", 330],
  ])("hue(%s) is about %d", (hex, expected) => {
    expect(Math.round(hue(hex))).toBe(expected);
    expect(hue("#777777")).toBeNaN();
  });

  it("spokenName reads labels and visible text, not hidden text", () => {
    const name = (html: string): string =>
      spokenName(parsePage(html).body.firstElementChild!);
    expect(name('<b aria-label=" Wi-Fi "><i>x</i></b>')).toBe("Wi-Fi");
    expect(name("<b><svg><title>Quiet</title></svg></b>")).toBe("Quiet");
    expect(name('<b><i aria-hidden="true">x</i> Close</b>')).toBe("Close");
    expect(name('<b aria-hidden="true">Quiet</b>')).toBe("");
    expect(name("<b> \n </b>")).toBe("");
  });

  it("names are compared without case, accents, spaces or zero-width", () => {
    expect(sameName("  CAF\u00c9\u200b  Miguel")).toBe(
      sameName("Cafe\u0301 miguel"),
    );
    expect(sameName("Dawn\u2019s")).toBe(sameName("DAWN'S"));
    expect(sameName("Devoci")).not.toBe(sameName("Devocion"));
  });

  it.each([
    ["CAF\u00c9 787", true],
    ["Caf\u00e9 787", false],
    ["787", false],
    ["", false],
    ["Black Cat LES", false],
  ])("isAllCaps(%j) is %s", (name, expected) => {
    expect(isAllCaps(name)).toBe(expected);
  });

  it("sweep: hasStreetAddress knows every address of the dataset", () => {
    expect(dataset.cafes.length).toBeGreaterThan(40);
    expect(
      dataset.cafes
        .map(({ address }) => address)
        .filter((address) => !hasStreetAddress(address)),
    ).toEqual([]);
  });

  // Written as in the live cafes table (public business addresses).
  it.each([
    "583 Avenue of the Americas",
    "2275-2375 Richmond Avenue Heartland Shopping Center",
    "251-73 Jericho Turnpike",
    "1 7 AVENUE",
    "532B FOREST AVENUE",
    "132 Park Ave S",
    "3421 E. Tremont Ave",
    "W 15th St",
    "82nd St",
    "37 Bowery",
    "6 Times Sq",
    "96 ST MARKS PLACE",
    "345 w 35th street, TRYP WYNDHAM HOTEL",
  ])("hasStreetAddress(%j)", (address) => {
    expect(hasStreetAddress(address)).toBe(true);
  });

  it.each([
    "",
    " \u200b ",
    "Union Square",
    "East Village",
    "8",
    "12 mentions",
    "Ninth Street Espresso",
    "9 good places to sit",
  ])("%j is no street address", (text) => {
    expect(hasStreetAddress(text)).toBe(false);
  });

  it.each([
    ["Open now", true],
    ["Opens at 8", true],
    ["Closed today", true],
    ["8am to 6 p.m.", true],
    ["08:00", true],
    ["Mon\u2013Fri", true],
    ["Hours unknown", true],
    ["Good for laptops, quiet in the morning", false],
    ["Open website", false],
    ["Sunny window seats", false],
    ["12 Monroe St", false],
    ["", false],
  ])("mentionsHours(%j) is %s", (text, expected) => {
    expect(mentionsHours(text)).toBe(expected);
  });

  it.each([
    ["1", 1],
    ["10", 10],
    [" 8 / 10 ", 8],
    ["Score 7 out of 10", 7],
    ["0", null],
    ["11", null],
    ["8.5", null],
    ["-1", null],
    ["\u2013", null],
    ["", null],
    ["8/5", null],
    ["\uff18", null],
  ])("shownScore(%j) is %s", (text, expected) => {
    expect(shownScore(text)).toBe(expected);
  });

  it.each([
    ["2026-12-01", true],
    ["2026-12-01T10:00:00Z", true],
    ["2026-02-30", false],
    ["2026-13-01", false],
    ["2026-12", false],
    ["last week", false],
    ["", false],
    [null, false],
  ])("realDate(%j) is a date: %s", (value, expected) => {
    expect(realDate(value) !== null).toBe(expected);
  });

  it("pngSize refuses what is not a whole PNG", () => {
    const real = readFileSync(
      webPath("design/mood-board/screenshots/a-390.png"),
    );
    expect(pngSize(real)?.width).toBeGreaterThan(0);
    expect(pngSize(real.subarray(0, real.length - 20))).toBeNull();
    expect(pngSize(Buffer.from("GIF89a".padEnd(60)))).toBeNull();
    expect(pngSize(Buffer.alloc(0))).toBeNull();
  });

  it("imagesWithAlt reads both ways of writing an image", () => {
    expect(
      imagesWithAlt("![One](a.png) ![](b.png)\n\n<img src='c.png' alt=' '>"),
    ).toEqual([
      { src: "a.png", alt: "One" },
      { src: "b.png", alt: "" },
      { src: "c.png", alt: "" },
    ]);
  });

  it.each([
    ['<img alt=" A bar ">', "A bar"],
    ['<img alt="">', ""],
    ['<div><img alt="A bar"></div>', "A bar"],
    ['<svg aria-label="A bar"><path/></svg>', "A bar"],
    ["<svg><title>A bar</title></svg>", "A bar"],
    ['<div aria-hidden="true"><img alt="A bar"></div>', ""],
    ['<img alt="A bar" aria-hidden="true">', ""],
    ["<svg><path/></svg>", ""],
  ])("photoName(%s) is %j", (html, expected) => {
    expect(photoName(parsePage(html).body.firstElementChild!)).toBe(expected);
  });

  it.each([
    ["<b>Name</b><i><svg></svg></i>", 0],
    ["<b>Name</b><i></i>", 1],
    ["<b>Name</b><i> \u200b </i>", 1],
    ['<b>Name</b><i class="thumb"><svg></svg></i>', 1],
    ['<b>Name</b><i class="row-photo-empty">No picture</i>', 1],
    ["<b>Name</b><img src='x.svg' alt=''>", 1],
    ["<b>Name</b><br>", 0],
  ])("standIns finds what takes a photo's place in %s", (html, count) => {
    expect(standIns(parsePage(html).body)).toHaveLength(count);
  });

  it("shapeCount counts what is drawn", () => {
    const count = (html: string): number =>
      shapeCount(parsePage(html).body.firstElementChild!);
    expect(count("<svg><rect/></svg>")).toBe(1);
    expect(count("<svg><g><rect/><path/></g><circle/></svg>")).toBe(3);
    expect(count("<svg><title>x</title></svg>")).toBe(0);
    expect(
      count(
        '<svg><defs><path/><path/><path/><clipPath id="c"><path/></clipPath></defs><rect/></svg>',
      ),
    ).toBe(1);
  });

  it("markdownBlocks splits as GitHub shows it, without emphasis", () => {
    expect(
      markdownBlocks(
        "One\ntwo\n\n- **Recommendation:** A\n  because\n- `B`\n1. C\n\n> D\n\n \n",
      ),
    ).toEqual(["One\ntwo", "Recommendation: A\n  because", "B", "C", "D"]);
    expect(markdownBlocks("One\nRecommendation: A")).toHaveLength(1);
    expect(markdownBlocks("One  \nRecommendation: A")).toHaveLength(2);
    expect(markdownBlocks("")).toEqual([]);
  });
});
