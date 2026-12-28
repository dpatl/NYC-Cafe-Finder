// Task 237: the mood board in web/design/mood-board/. Reads committed files
// only: no network, no browser, no database.
//
// Readings chosen where the spec left room:
// - Buttons, inputs, headings, header and footer are found by their HTML
//   element. HTML has no element for the other samples, so they are marked
//   data-sample="badge" | "cafe-card" | "cafe-card-photo" | "cafe-row".
// - The page's references are a list (one <li> each) inside id="references";
//   README.md has them under a heading containing "References".
// - Markup is in the file, not built by a script, so it can be read here.
// - Colour tokens are read from globals.css when the test runs.
// - "Under 200 KB" and "under 3 MB" are decimal, which also meets the binary
//   reading.
//
// Criterion 7 (scroll width, rendered fonts, failed requests) needs a real
// browser and is not covered here.
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio, isHex6 } from "./helpers/contrast";
import {
  colourTokens,
  cssRefs,
  isSentence,
  localPath,
  markdownImages,
  markdownLinks,
  markdownSection,
  pageRefs,
  palette,
  parsePage,
  plain,
  sameUrl,
  shownMarkdown,
  squash,
} from "./helpers/mood-board";
import {
  baseRef,
  git,
  gitStatus,
  lines,
  readWeb,
  walkWeb,
  webPath,
} from "./helpers/repo";

const BOARD = "design/mood-board";

const DIRECTIONS = [
  {
    id: "a",
    name: "Morning paper",
    headline: "Newsreader",
    text: "Source Sans 3",
  },
  {
    id: "b",
    name: "Corner coffeehouse",
    headline: "Fraunces",
    text: "Nunito Sans",
  },
  {
    id: "c",
    name: "Tiled counter",
    headline: "DM Serif Display",
    text: "DM Sans",
  },
] as const;

const SURFACES = [
  "card",
  "popover",
  "primary",
  "secondary",
  "accent",
  "muted",
  "destructive",
  "warning",
  "success",
];

/** [foreground token, background token, least ratio] */
const PAIRS: ReadonlyArray<readonly [string, string, number]> = [
  ["--foreground", "--background", 4.5],
  ["--muted-foreground", "--background", 4.5],
  ["--muted-foreground", "--card", 4.5],
  ...SURFACES.map(
    (name) => [`--${name}-foreground`, `--${name}`, 4.5] as const,
  ),
  ["--input", "--background", 3],
  ["--ring", "--background", 3],
];

const readBoard = (file: string): string => readWeb(BOARD, file);
const page = (): Document => parsePage(readBoard("index.html"));
const readme = (): string => shownMarkdown(readBoard("README.md"));
const tokens = (): string[] => colourTokens(readWeb("src/app/globals.css"));

/** Files of the board, relative to its folder. */
const boardFiles = (folder = ""): string[] =>
  walkWeb(BOARD)
    .map((file) => file.slice(BOARD.length + 1))
    .filter((file) => file.startsWith(folder));

const isFile = (file: string): boolean =>
  existsSync(webPath(BOARD, file)) && statSync(webPath(BOARD, file)).isFile();

/** The page's CSS: each <style>, and each linked stylesheet in the folder. */
function stylesheets(): Array<{ css: string; folder: string }> {
  return [...page().querySelectorAll("style, link[rel~=stylesheet]")].map(
    (element) => {
      if (element.localName === "style") {
        return { css: element.textContent ?? "", folder: "" };
      }
      const href = element.getAttribute("href") ?? "";
      const file = localPath(href);
      if (file === null) throw new Error(`Stylesheet is not local: ${href}`);
      return { css: readBoard(file), folder: path.posix.dirname(file) };
    },
  );
}

const allCss = (): string =>
  stylesheets()
    .map(({ css }) => css)
    .join("\n");

function section(id: string): Element {
  const found = page().querySelector(`section[data-direction="${id}"]`);
  if (found === null) throw new Error(`No section with data-direction="${id}"`);
  return found;
}

function paletteOf(id: string): Map<string, string> {
  const found = palette(allCss(), id);
  if (found.size === 0) {
    throw new Error(`No [data-direction="${id}"] { --token: #rrggbb } rule`);
  }
  return found;
}

/** @font-face rules: family, and the woff2 files it loads. */
function fontFaces(): Array<{ family: string; files: string[] }> {
  return stylesheets().flatMap(({ css, folder }) =>
    [...css.matchAll(/@font-face\s*\{([^}]*)\}/gi)].map((hit) => ({
      family: plain(
        /font-family\s*:\s*([^;]+)/i.exec(hit[1] ?? "")?.[1],
      ).replace(/["']/g, ""),
      files: cssRefs(hit[0]).map(
        (ref) => localPath(ref, folder === "." ? "" : folder) ?? ref,
      ),
    })),
  );
}

/** Paragraphs, list items and table rows of the README. */
const readmeBlocks = (): string[] =>
  readme().split(/\n\s*\n|\n(?=\s*(?:[-*+]|\d+\.)\s)|\n(?=\s*\|)/);

const photos = (): string[] =>
  boardFiles("images/").filter((file) =>
    /\.(?:jpe?g|png|webp|avif|gif|svg)$/i.test(file),
  );

describe("criterion 1: three directions, each with the same samples", () => {
  it("has exactly three sections, data-direction a, b and c", () => {
    const ids = [...page().querySelectorAll("section[data-direction]")].map(
      (element) => element.getAttribute("data-direction"),
    );
    expect(ids.sort()).toEqual(["a", "b", "c"]);
  });

  it("no direction sits inside another", () => {
    expect(
      page().querySelectorAll("[data-direction] section[data-direction]"),
    ).toHaveLength(0);
  });

  it.each(DIRECTIONS)("$id names itself: $name", ({ id, name }) => {
    expect(plain(section(id).textContent).toLowerCase()).toContain(
      name.toLowerCase(),
    );
  });

  it.each(DIRECTIONS)(
    "$id has a headline, buttons, a text input, badges, a header and a footer",
    ({ id }) => {
      const root = section(id);
      const count = (selector: string): number =>
        root.querySelectorAll(selector).length;
      expect(count("h1, h2"), "h1 or h2").toBeGreaterThan(0);
      // Primary, secondary and outline.
      expect(count("button"), "buttons").toBeGreaterThanOrEqual(3);
      expect(
        count(
          'input:not([type]), input[type="text" i], input[type="search" i]',
        ),
        "text or search input",
      ).toBeGreaterThan(0);
      expect(count("header"), "header").toBeGreaterThan(0);
      expect(count("footer"), "footer").toBeGreaterThan(0);
      const badges = [...root.querySelectorAll('[data-sample="badge"]')].map(
        (badge) => plain(badge.textContent),
      );
      // At least success, warning and destructive.
      expect(badges.length, "badges").toBeGreaterThanOrEqual(3);
      expect(badges).not.toContain("");
    },
  );

  it.each(DIRECTIONS)("$id has a cafe card without a photo", ({ id }) => {
    const cards = [
      ...section(id).querySelectorAll('[data-sample="cafe-card"]'),
    ];
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      expect(plain(card.textContent)).not.toBe("");
      expect(
        card.querySelectorAll('img, picture, video, [style*="url("]'),
      ).toHaveLength(0);
    }
  });

  it.each(DIRECTIONS)(
    "$id has one card with a photo (or a block labelled photo) and a plain row",
    ({ id }) => {
      const root = section(id);
      const cards = root.querySelectorAll('[data-sample="cafe-card-photo"]');
      expect(cards).toHaveLength(1);
      const card = cards[0]!;
      const labels = [card, ...card.querySelectorAll("[aria-label]")].map(
        (element) =>
          `${element.textContent ?? ""} ${element.getAttribute("aria-label") ?? ""}`,
      );
      expect(
        card.querySelector("img[src]") !== null ||
          labels.some((label) => /\bphoto\b/i.test(label)),
      ).toBe(true);
      expect(
        root.querySelectorAll('[data-sample="cafe-row"]').length,
      ).toBeGreaterThan(0);
    },
  );

  it("the samples have the same content in all three, so only the look differs", () => {
    const content = (id: string): string[] =>
      [...section(id).querySelectorAll("[data-sample], button")].map(
        (element) => plain(element.textContent),
      );
    expect(content("a").length).toBeGreaterThan(0);
    expect(content("b")).toEqual(content("a"));
    expect(content("c")).toEqual(content("a"));
  });

  it("the page says its cafes are samples, and none has a fixture cafe's name", () => {
    const { body } = page();
    expect(plain(body.textContent)).toMatch(/\bsamples?\b/i);
    const real = new Set(
      (
        JSON.parse(readWeb("fixtures/dataset.json")) as {
          cafes: Array<{ name: string }>;
        }
      ).cafes.map((cafe) => plain(cafe.name).toLowerCase()),
    );
    expect(real.size).toBeGreaterThan(0);
    const samples = [
      ...body.querySelectorAll('[data-sample^="cafe-"] *'),
    ].filter((element) => element.childElementCount === 0);
    expect(samples.length).toBeGreaterThan(0);
    expect(
      samples
        .map((element) => plain(element.textContent))
        .filter((text) => real.has(text.toLowerCase())),
    ).toEqual([]);
  });

  it("is set up for a phone and for opening as a file", () => {
    const { head } = page();
    expect(head.querySelector('meta[charset="utf-8" i]')).not.toBeNull();
    expect(
      head.querySelector('meta[name="viewport"]')?.getAttribute("content"),
    ).toMatch(/width=device-width/);
    // Browsers refuse module scripts from file:// addresses.
    expect(page().querySelectorAll('script[type="module"][src]')).toHaveLength(
      0,
    );
  });
});

describe("criterion 2: each palette defines every colour token", () => {
  it("globals.css gives every token the contrast pairs need", () => {
    expect(tokens()).toEqual(
      expect.arrayContaining([
        ...new Set(PAIRS.flatMap(([front, back]) => [front, back])),
        "--border",
      ]),
    );
  });

  it.each(DIRECTIONS)("$id has every token as 6-digit hex", ({ id }) => {
    const colours = paletteOf(id);
    const wrong = tokens()
      .filter((token) => !isHex6(colours.get(token) ?? ""))
      .map((token) => `${token}: ${colours.get(token) ?? "missing"}`);
    expect(wrong).toEqual([]);
  });

  it.each(DIRECTIONS)(
    "$id shows each token's name and hex, and no hex that is not in its palette",
    ({ id }) => {
      const colours = paletteOf(id);
      const text = plain(section(id).textContent).toLowerCase();
      const missing = tokens().filter(
        (token) =>
          !new RegExp(`(?<![a-z-])${token.slice(2)}(?![a-z-])`).test(
            text.replaceAll("--", " "),
          ) || !text.includes((colours.get(token) ?? "missing").toLowerCase()),
      );
      expect(missing).toEqual([]);
      const known = [...colours.values()].map((value) => value.toLowerCase());
      const shown = text.match(/#[0-9a-f]{6}(?![0-9a-f])/g) ?? [];
      expect(shown.filter((hex) => !known.includes(hex))).toEqual([]);
    },
  );

  it("the three palettes differ", () => {
    const all = DIRECTIONS.map(({ id }) =>
      tokens()
        .map((token) => paletteOf(id).get(token)?.toLowerCase())
        .join(),
    );
    expect(new Set(all).size).toBe(3);
  });
});

describe("criterion 3: contrast in each palette", () => {
  it.each(DIRECTIONS)("$id meets the least ratio for every pair", ({ id }) => {
    const colours = paletteOf(id);
    const low = PAIRS.flatMap(([front, back, least]) => {
      const one = colours.get(front) ?? "";
      const other = colours.get(back) ?? "";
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
});

describe("criterion 4: index.html loads nothing from another host", () => {
  it("every src, stylesheet and other loaded address is a file in the folder", () => {
    // "#id" points into the page itself (an inline SVG symbol or filter).
    const refs = pageRefs(page()).filter((ref) => !ref.startsWith("#"));
    const wrong = refs.filter((ref) => {
      const file = localPath(ref);
      return file === null || !isFile(file);
    });
    expect(wrong).toEqual([]);
  });

  it("so is every address in a linked stylesheet", () => {
    const wrong = stylesheets().flatMap(({ css, folder }) =>
      cssRefs(css)
        .filter((ref) => !ref.startsWith("#"))
        .filter((ref) => {
          const file = localPath(ref, folder === "." ? "" : folder);
          return file === null || !isFile(file);
        }),
    );
    expect(wrong).toEqual([]);
  });

  it("nothing moves the base address, redirects, embeds a page or fetches by script", () => {
    const html = page();
    expect(
      html.querySelectorAll(
        'base, meta[http-equiv="refresh" i], iframe[srcdoc]',
      ),
    ).toHaveLength(0);
    const code = [...html.querySelectorAll("script")]
      .map((script) => {
        const file = localPath(script.getAttribute("src") ?? "");
        return file === null ? script.textContent : readBoard(file);
      })
      .join("\n");
    expect(code).not.toMatch(
      /https?:|["'`]\/\/|\bfetch\s*\(|XMLHttpRequest|\bimport\s*\(/,
    );
  });
});

describe("criterion 5: references, credits and font licences", () => {
  function pageReferences(): Array<{ url: string; text: string }> {
    const list = page().querySelectorAll("#references");
    expect(list, 'one element with id="references"').toHaveLength(1);
    return [...list[0]!.querySelectorAll("li")].map((item) => {
      const links = [...item.querySelectorAll("a[href]")];
      expect(links, plain(item.textContent)).toHaveLength(1);
      expect(plain(links[0]!.textContent), "link text").not.toBe("");
      const rest = item.cloneNode(true) as Element;
      rest.querySelector("a")?.remove();
      return {
        url: links[0]!.getAttribute("href") ?? "",
        text: plain(rest.textContent),
      };
    });
  }

  function readmeReferences(): Array<{ url: string; text: string }> {
    const text = markdownSection(readBoard("README.md"), /references/i);
    if (text === null) throw new Error('README.md has no "References" heading');
    const links = markdownLinks(text);
    return links.map((link, index) => ({
      url: link.url,
      text: text.slice(link.end, links[index + 1]?.index),
    }));
  }

  it.each([
    ["the page", pageReferences],
    ["README.md", readmeReferences],
  ])("%s lists 3 to 5, each an https link and a sentence", (_where, read) => {
    const found = read();
    expect(found.length).toBeGreaterThanOrEqual(3);
    expect(found.length).toBeLessThanOrEqual(5);
    expect(found.filter(({ url }) => !/^https:\/\/[^/]+/.test(url))).toEqual(
      [],
    );
    expect(found.filter(({ text }) => !isSentence(text))).toEqual([]);
    expect(new Set(found.map(({ url }) => sameUrl(url))).size).toBe(
      found.length,
    );
  });

  it("the page and README.md list the same references", () => {
    const urls = (found: Array<{ url: string }>): string[] =>
      found.map(({ url }) => sameUrl(url)).sort();
    expect(urls(readmeReferences())).toEqual(urls(pageReferences()));
  });

  it("every image in images/ is credited in README.md and on the page", () => {
    readBoard("README.md");
    const links = [...page().querySelectorAll('a[href^="https://"]')].map(
      (link) => sameUrl(link.getAttribute("href") ?? ""),
    );
    const uncredited = photos().filter((file) => {
      const name = path.posix.basename(file);
      return !readmeBlocks().some((block) => {
        const sources = markdownLinks(block).filter(({ url }) =>
          url.startsWith("https://"),
        );
        return (
          block.includes(name) &&
          sources.some(({ url }) => links.includes(sameUrl(url))) &&
          /\bCC0\b|\bCC[ -]BY\b(?![ -](?:NC|ND|SA))|\bUnsplash\b|\bPexels\b/i.test(
            block,
          ) &&
          (/\b(?:by|author|photographer)\b/i.test(
            block.replace(/CC[ -]BY/gi, ""),
          ) ||
            block.split("|").filter((cell) => cell.trim() !== "").length >= 4)
        );
      });
    });
    expect(uncredited).toEqual([]);
  });

  it("there are at most 3 photos, each under 200 KB", () => {
    readBoard("index.html");
    expect(photos().length).toBeLessThanOrEqual(3);
    expect(
      photos().filter((file) => statSync(webPath(BOARD, file)).size >= 200_000),
    ).toEqual([]);
  });

  it.each(DIRECTIONS)(
    "$id has its two families in fonts/: $headline and $text",
    ({ headline, text }) => {
      for (const family of [headline, text]) {
        const files = fontFaces()
          // Fontsource calls its variable files "<Family> Variable".
          .filter(
            (face) =>
              squash(face.family).replace(/variable$/, "") === squash(family),
          )
          .flatMap((face) => face.files);
        expect(files.length, `@font-face for ${family}`).toBeGreaterThan(0);
        for (const file of files) {
          expect(file).toMatch(/^fonts\/.+\.woff2$/);
          expect(isFile(file), file).toBe(true);
        }
      }
    },
  );

  it("fonts/ holds only real woff2 files the page uses, and licences", () => {
    const fonts = boardFiles("fonts/").filter(
      (file) => !/\.(txt|md)$|licen[cs]e|ofl/i.test(file),
    );
    expect(fonts.length).toBeGreaterThan(0);
    const used = new Set(fontFaces().flatMap((face) => face.files));
    expect(
      fonts.filter(
        (file) =>
          !file.endsWith(".woff2") ||
          !used.has(file) ||
          readFileSync(webPath(BOARD, file)).toString("latin1", 0, 4) !==
            "wOF2",
      ),
    ).toEqual([]);
  });

  it("every font family has an OFL licence text beside its files", () => {
    const faces = fontFaces();
    expect(faces.length).toBeGreaterThan(0);
    const missing = faces.flatMap(({ family, files }) =>
      files
        .filter((file) => {
          const folder = path.posix.dirname(file);
          const alone = faces.every(
            (face) =>
              face.family === family ||
              face.files.every((other) => path.posix.dirname(other) !== folder),
          );
          const name = squash(family).replace(/variable$/, "");
          return !boardFiles(`${folder}/`)
            .filter((other) => path.posix.dirname(other) === folder)
            .filter((other) => !other.endsWith(".woff2"))
            .some((other) => {
              const text = readBoard(other);
              return (
                /SIL OPEN FONT LICENSE/i.test(text) &&
                (alone ||
                  squash(path.posix.basename(other)).includes(name) ||
                  squash(text).includes(name))
              );
            });
        })
        .map((file) => `${family}: ${file}`),
    );
    expect(missing).toEqual([]);
  });
});

describe("criterion 6: README.md on GitHub", () => {
  const images = (): string[] => markdownImages(readBoard("README.md"));

  it("every image and relative link is a file git would commit", () => {
    const files = lines(
      git(
        "ls-files",
        "--cached",
        "--others",
        "--exclude-standard",
        `web/${BOARD}`,
      ),
    ).map((file) => file.slice(`web/${BOARD}/`.length));
    const links = markdownLinks(readme())
      .map(({ url }) => url)
      .filter((url) => !/^(?:https:\/\/|#)/.test(url));
    expect(images().length).toBeGreaterThan(0);
    expect(
      [...images(), ...links].filter((ref) => {
        const file = localPath(ref);
        return (
          file === null ||
          !files.some((name) => name === file || name.startsWith(`${file}/`))
        );
      }),
    ).toEqual([]);
  });

  it.each(
    DIRECTIONS.flatMap(({ id }) => [390, 1440].map((width) => ({ id, width }))),
  )("shows one $width px screenshot of direction $id", ({ id, width }) => {
    const shown = images().filter((ref) => {
      const parts = path.posix
        .basename(ref)
        .toLowerCase()
        .split(/[^a-z0-9]+/);
      return (
        parts.includes(id) &&
        parts.some((part) => part.replace(/(?:px|w)$/, "") === String(width))
      );
    });
    expect(shown, `e.g. screenshots/${id}-${width}.png`).toHaveLength(1);
    const file = localPath(shown[0]!) ?? "";
    expect(file).toMatch(/^screenshots\/.+\.png$/);
    const png = readFileSync(webPath(BOARD, file));
    expect(png.toString("latin1", 1, 4)).toBe("PNG");
    // One, two or three device pixels per CSS pixel.
    expect([1, 2, 3].map((scale) => scale * width)).toContain(
      png.readUInt32BE(16),
    );
  });

  it("holds six different screenshots and no others", () => {
    const files = boardFiles("screenshots/");
    expect(files).toHaveLength(6);
    const contents = files.map((file) =>
      readFileSync(webPath(BOARD, file)).toString("base64"),
    );
    expect(new Set(contents).size).toBe(6);
  });

  it("names each direction and ends with how to answer", () => {
    const text = readme();
    for (const { name } of DIRECTIONS) {
      expect(text.toLowerCase()).toContain(name.toLowerCase());
    }
    const answer = text.search(/\bA,\s+B,?\s+or\s+C\b/i);
    expect(answer, '"reply A, B or C"').toBeGreaterThan(-1);
    expect(answer).toBeGreaterThan(text.search(/^#+\s.*references/im));
    expect(text.slice(answer)).toMatch(/\bmix\b/i);
  });

  it("the folder is under 3 MB in total", () => {
    const files = boardFiles();
    expect(files).toEqual(expect.arrayContaining(["index.html", "README.md"]));
    const total = files.reduce(
      (sum, file) => sum + statSync(webPath(BOARD, file)).size,
      0,
    );
    expect(total).toBeLessThan(3_000_000);
  });

  it("web/README.md lists design/mood-board/ in its folder table", () => {
    expect(readWeb("README.md")).toMatch(
      /^\|[^|\n]*design\/mood-board\/[^|\n]*\|/m,
    );
  });
});

describe("criterion 8: the app itself is unchanged", () => {
  // Only while the board is new: once it is on main, later tasks change
  // web/src and package.json freely.
  const base = baseRef();
  const isNew =
    base !== null &&
    gitStatus("cat-file", "-e", `${base}:web/${BOARD}/index.html`) !== 0;

  it.skipIf(!isNew)(
    "package.json, its lockfile and web/src are as on main",
    () => {
      const fork = lines(git("merge-base", base ?? "", "HEAD"))[0];
      expect(fork).toBeDefined();
      const paths = ["web/package.json", "web/package-lock.json", "web/src"];
      const changed = git("diff", "--name-only", fork ?? "", "--", ...paths);
      expect(changed).not.toBeNull();
      expect([
        ...lines(changed),
        ...lines(
          git("ls-files", "--others", "--exclude-standard", "--", ...paths),
        ),
      ]).toEqual([]);
    },
  );
});

// The readers above decide what passes, so they are tested on awkward input.
describe("the readers used by these tests", () => {
  it("colourTokens reads top-level :root colours only", () => {
    const css = `:root { --a: oklch(1 0 0); --b: #FFF; --radius: 1rem;
      --font: "x", serif; /* --c: #000000; */ color: red }
      @media print { :root { --d: #000000 } } .x { --e: #000000 }`;
    expect(colourTokens(css)).toEqual(["--a", "--b"]);
    expect(colourTokens("")).toEqual([]);
  });

  it("palette takes the direction's own rules, last value first", () => {
    const css = `[data-direction="a"], .x { --p: #111111; --q: #222222 }
      section[data-direction='a'] { --p: #333333 }
      [data-direction=b] { --p: #444444 }
      [data-direction="a"] .card { --p: #555555 }
      [data-direction="ab"] { --p: #666666 }
      @media print { [data-direction="a"] { --p: #777777 } }
      /* [data-direction="a"] { --p: #888888 } */`;
    expect([...palette(css, "a")]).toEqual([
      ["--p", "#333333"],
      ["--q", "#222222"],
    ]);
    expect(palette(css, "b").get("--p")).toBe("#444444");
    expect(palette(css, "c").size).toBe(0);
  });

  it("pageRefs and cssRefs find everything a page loads, but not links", () => {
    const html = `<link rel="stylesheet" href="1.css"><link rel=preconnect href="//2">
      <style>@import "3.css"; @import url(4.css); /* url(no) */
        x { background: url( '5.png' ), URL(6.png);
            background: image-set("7.png" 1x, url("8.png") 2x) }</style>
      <img src="9.png" srcset="10.png 1x, 11.png 2x"><!-- <img src="no"> -->
      <p style="background:url(&quot;12.png&quot;)"></p>
      <svg><use href="#s"/><image xlink:href="13.png"/></svg>
      <video poster="14.png"></video><object data="15.svg"></object>
      <script src="16.js"></script><a href="https://no.example">x</a>`;
    expect(pageRefs(parsePage(html)).sort()).toEqual(
      [
        ...["1.css", "//2", "3.css", "4.css", "5.png", "6.png", "7.png"],
        ...["8.png", "9.png", "10.png", "11.png", "12.png", "#s", "13.png"],
        ...["14.png", "15.svg", "16.js"],
      ].sort(),
    );
  });

  it.each([
    ["fonts/a.woff2", "fonts/a.woff2"],
    ["./a%20b.png?v=1#x", "a b.png"],
    ["images/../a.png", "a.png"],
    ["", null],
    ["  ", null],
    ["#x", null],
    ["https://x.example/a.png", null],
    [" HTTPS://x.example/a.png", null],
    ["//x.example/a.png", null],
    ["\\\\x.example\\a.png", null],
    ["/a.png", null],
    ["../a.png", null],
    ["file:///a.png", null],
    ["data:image/png;base64,AAAA", null],
    ["C:\\a.png", null],
    ["%E0%A4%A", null],
  ])("localPath(%j) is %j", (ref, expected) => {
    expect(localPath(ref)).toBe(expected);
  });

  it("localPath resolves from a stylesheet's folder", () => {
    expect(localPath("../fonts/a.woff2", "css")).toBe("fonts/a.woff2");
    expect(localPath("../../a.woff2", "css")).toBeNull();
  });

  it("Markdown readers skip comments and code, and tell images from links", () => {
    const markdown = [
      "# Board",
      "![A](a.png) <img src='b.png' width=390> <!-- ![no](no.png) -->",
      "```",
      "![no](no.png)",
      "```",
      "## References",
      "- [One](https://one.example/): text",
      "### More",
      "- <https://two.example>",
      "## End",
      "[no](https://no.example)",
    ].join("\r\n");
    expect(markdownImages(markdown)).toEqual(["a.png", "b.png"]);
    const text = markdownSection(markdown, /references/i) ?? "";
    expect(markdownLinks(text).map(({ url }) => url)).toEqual([
      "https://one.example/",
      "https://two.example",
    ]);
    expect(markdownLinks("[![A](a.png)](a-big.png)")).toHaveLength(1);
    expect(markdownSection(markdown, /nothing/)).toBeNull();
  });

  it.each([
    ["", false],
    [" \u200b ", false],
    ["https://a.example/one/two/three/four/five", false],
    ["Four words are few", false],
    ["Caf\u00e9 cr\u00e8me tones behind plain text.", true],
  ])("isSentence(%j) is %s", (text, expected) => {
    expect(isSentence(text)).toBe(expected);
  });
});
