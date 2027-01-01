// @vitest-environment node
//
// Task 111, acceptance criteria 1, 2, 3 and 7: the fixture smoke run.
//
// The surface these tests assume (chosen by the test writer; the spec leaves
// the shape open):
//
//   web/scripts/smoke.mjs
//     Importing it starts nothing. Run as `node scripts/smoke.mjs` it builds,
//     starts `next start` with the fixture, checks the pages, stops the
//     server and exits 0 only if every page passed. Its output names the port
//     it used as `localhost:<port>` or `127.0.0.1:<port>` (the line
//     `next start` prints is enough if its output is passed through).
//
//     export const PAGES: ReadonlyArray<{ path: string }>
//       The pages it fetches, `path` exactly as listed in the spec.
//     export function checkPage(
//       path: string,
//       response: { status: number; url: string; body: string },
//     ): string[]
//       The problems with one fetched page; [] means it passed. `url` is the
//       address the fetch ended at after redirects; `body` is the HTML.
//
// The real script runs once (about 15 seconds: one `next build`). The last
// tests (task 240) start `next start` on the build it leaves in `.next`.
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import { pathToFileURL } from "node:url";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { toPublicDataset } from "../src/lib/public/data";
import { displayName } from "../src/lib/public/display-name";
import { publicCafeProfile } from "../src/lib/public/profile";
import {
  decodeEntities,
  everythingServed,
  leakedIn,
  plainText,
  secretsOf,
} from "./helpers/cafe-page";
import { movesWhenReduced } from "./helpers/design-css";
import { forkPoint, gitStatus, readWeb, webPath } from "./helpers/repo";
import { loadFixture } from "./helpers/rows";
import { ownerWordsIn, PLAIN_PROBLEM } from "./helpers/visitor-words";

// Task 174: the public mapping and profile are read to name the map cafe.
vi.mock("server-only", () => ({}));

interface FakeResponse {
  status: number;
  url: string;
  body: string;
}

interface SmokeModule {
  PAGES: ReadonlyArray<{ path: string }>;
  checkPage: (path: string, response: FakeResponse) => string[];
}

const SMOKE = webPath("scripts", "smoke.mjs");
const ORIGIN = "http://localhost:4123";

const HOME = "/";
// Task 455 (was "quiet cafe in Williamsburg", which listed Devocion): a wish
// filters now, and no cafe of the fixture is confirmed for this search, so its
// message is served. The chips alone have cafes.
const SEARCH = "/?q=quiet+cafe+with+outlets+in+Williamsburg";
const CHIP_ON = "/?with=wifi";
/** Not a smoke page: a search with six cafes, on the built app only. */
const PLACE = "/?q=Williamsburg";
const NO_MATCH = "No cafes match";
const EXAMPLE_TEXT = "quiet cafe with outlets in Williamsburg";
// Task 452: an old link to the map view of the second page.
const OLD_LINK = "/?view=map&page=2";
const HOME_H1 = "Find a cafe to work from";
const CAFES = "/cafes";
const CAFE = "/cafes/739";
const MISSING = "/cafes/999999";
// Task 307: the owner's page. The two addresses above are the public page
// since task 311.
const ADMIN_CAFE = "/admin/cafes/739";
const ADMIN_MISSING = "/admin/cafes/999999";
const CONFLICTS = "/conflicts";
const EXPLORE = "/explore";
// Task 410: the samples of the design system, for the owner.
const DESIGN = "/admin/design";
const WIFI_BAR = "/explore?rowSet=mentions&groupBy=attribute&bar=wifi";

// Cafe 739 in web/fixtures/dataset.json (a real row, public inspection data).
const CAFE_739_NAME = "FELIX ROASTING CO.";
// Task 461: the name as the sheet shows it.
const SHEET_739_NAME = "Felix Roasting Co.";

const LABELS = [
  "attribute disagreement",
  "identity doubt",
  "newer contradicts older",
];

function html(inner: string): string {
  return `<!DOCTYPE html><html><head><title>NYC Cafe Finder</title></head><body><header><nav>Cafes Conflicts Explore</nav></header><main>${inner}</main></body></html>`;
}

/** Task 452: the home page, which has no header or footer. */
function homeBody(q: string, names: readonly string[], more = ""): string {
  const rows = names.map(
    (name, i) => `<a href="/cafes/${i + 1}"><span>${name}</span></a>`,
  );
  return `<!DOCTYPE html><html><head><title>${HOME_H1}</title></head><body><main><h1 class="sr-only">${HOME_H1}</h1><form action="/"><input name="q" value="${q}"/></form><section><h2>Cafes nearby</h2>${more}${rows.join("")}<a href="/cafes">Owner</a></section></main></body></html>`;
}

/** A response each page should pass with. */
const GOOD: Record<string, FakeResponse> = {
  [HOME]: {
    status: 200,
    url: `${ORIGIN}/`,
    body: homeBody("", ["787 Coffee", "Kona Coffee Roasters"]),
  },
  [OLD_LINK]: {
    status: 200,
    url: `${ORIGIN}${OLD_LINK}`,
    body: homeBody("", ["787 Coffee", "Kona Coffee Roasters"]),
  },
  [SEARCH]: {
    status: 200,
    url: `${ORIGIN}${SEARCH}`,
    body: homeBody(
      EXAMPLE_TEXT,
      [],
      `<p>${NO_MATCH} this search.</p><a href="/">Clear all</a>`,
    ),
  },
  [CHIP_ON]: {
    status: 200,
    url: `${ORIGIN}${CHIP_ON}`,
    body: homeBody("", ["Café Miguel", "Capital One Cafe", "Devocion"]),
  },
  [CAFES]: {
    status: 200,
    url: `${ORIGIN}/cafes`,
    body: html("<h1>All cafes</h1><p>Showing 50 cafes</p>"),
  },
  [CAFE]: {
    status: 200,
    url: `${ORIGIN}${CAFE}`,
    // Amended by task 311 (was: the owner page, through a redirect) and by task
    // 461 (was: the page with "Working here" and the stored name).
    body: `<!DOCTYPE html><html><head><title>${SHEET_739_NAME} | NYC Cafe Finder</title></head><body><main><section aria-label="${SHEET_739_NAME}"><h1>${SHEET_739_NAME}</h1><p>Midtown</p><a href="https://www.google.com/maps/dir/">Directions</a><a href="https://felixroastingco.com">Website</a><h2>Good to know</h2><ul><li>Reports vary on outlets</li></ul><h2>Address</h2><address>450 Park Avenue South, Manhattan, NY 10016</address><a href="https://maps.apple.com/">Open in Apple Maps</a></section></main></body></html>`,
  },
  [ADMIN_CAFE]: {
    status: 200,
    url: `${ORIGIN}${ADMIN_CAFE}`,
    body: html(
      `<h1>${CAFE_739_NAME}</h1><h2>Why work friendly</h2><dt>outlets</dt><dd>yes</dd>`,
    ),
  },
  [MISSING]: {
    status: 404,
    url: `${ORIGIN}${MISSING}`,
    body: "", // Set in beforeAll from the real not-found page (task 240).
  },
  [CONFLICTS]: {
    status: 200,
    url: `${ORIGIN}${CONFLICTS}`,
    body: html(LABELS.map((label) => `<button>${label} (3)</button>`).join("")),
  },
  [EXPLORE]: {
    status: 200,
    url: `${ORIGIN}${EXPLORE}`,
    body: html("<h1>Explore</h1><a>Manhattan: 2,117</a>"),
  },
  [WIFI_BAR]: {
    status: 200,
    url: `${ORIGIN}${WIFI_BAR}`,
    body: html(
      '<a href="#rows">wifi: 128</a><h2 id="rows">wifi: 128 rows</h2>',
    ),
  },
};

function variant(path: string, change: Partial<FakeResponse>): FakeResponse {
  const good = GOOD[path];
  if (good === undefined) throw new Error(`no good response for ${path}`);
  return { ...good, ...change };
}

let smoke: SmokeModule;

/** The page of task 410 as HTML, or only its heading while there is none. */
async function designBody(): Promise<string> {
  const file = webPath("src", "app", "admin", "design", "page.tsx");
  if (!existsSync(file)) return html("<h1>Design samples</h1>");
  const page = (await import(/* @vite-ignore */ file)) as {
    default: ComponentType;
  };
  return html(renderToStaticMarkup(createElement(page.default)));
}

// Task 174: the local map adds `/map` and `/map?show=all&cafe=<id>` (any
// eligible fixture cafe; 739 is a good one). The good bodies below hold the
// texts the real page shows; the smoke rules must ask only for texts in them.
const MAP = "/map";
const MAP_CAFE_PATTERN = /^\/map\?show=all&cafe=([1-9][0-9]*)$/;
let mapCafePath = "";
let mapCafeName = "";

// Task 240: the heading of `src/app/not-found.tsx`. The wording is free, so it
// is read from the page itself.
let missingHeading = "";

/**
 * `/cafes/999999` as `next start` sends it (captured 2026-12-28, Next 16.5.1):
 * `notFound()` in a page gives a 404 whose HTML body is empty, with the page in
 * the script data that the browser draws. There is no `<h1>` tag in it.
 */
function missingBody(heading: string): string {
  const data = JSON.stringify(
    `8:[["$","h1",null,{"children":${JSON.stringify(heading)}}]]`,
  );
  return `<!DOCTYPE html><html id="__next_error__"><head></head><body><script>self.__next_f.push([1,${data}])</script></body></html>`;
}

async function readMissingHeading(): Promise<string> {
  const file = webPath("src", "app", "not-found.tsx");
  if (!existsSync(file)) return "";
  const page = (await import(/* @vite-ignore */ file)) as {
    default: ComponentType;
  };
  const markup = renderToStaticMarkup(createElement(page.default));
  return (/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(markup)?.[1] ?? "")
    .replace(/<[^>]*>/g, "")
    .trim();
}

function mapCafeBody(name: string): string {
  return html(
    `<h1>Map</h1><p>38 cafes</p><a href="/map">Show work-friendly only</a>` +
      `<div data-map></div><section><h2>${name}</h2>` +
      `<a href="/map?show=all">Close</a><h3>Wifi</h3><p>a quote</p></section>`,
  );
}

beforeAll(async () => {
  if (!existsSync(SMOKE)) {
    throw new Error("Expected web/scripts/smoke.mjs to exist");
  }
  smoke = (await import(pathToFileURL(SMOKE).href)) as SmokeModule;
  missingHeading = await readMissingHeading();
  for (const path of [MISSING, ADMIN_MISSING]) {
    GOOD[path] = {
      status: 404,
      url: `${ORIGIN}${path}`,
      body: missingBody(missingHeading),
    };
  }
  GOOD[DESIGN] = {
    status: 200,
    url: `${ORIGIN}${DESIGN}`,
    body: await designBody(),
  };
  GOOD[MAP] = {
    status: 200,
    url: `${ORIGIN}${MAP}`,
    body: html(
      '<h1>Map</h1><p>3 work-friendly cafes</p><a href="/map?show=all">Show all 38 cafes</a><div data-map></div>',
    ),
  };
  mapCafePath =
    smoke.PAGES.map((page) => page.path).find((p) =>
      MAP_CAFE_PATTERN.test(p),
    ) ?? "";
  const id = Number(MAP_CAFE_PATTERN.exec(mapCafePath)?.[1] ?? NaN);
  const profile = Number.isNaN(id)
    ? null
    : publicCafeProfile(toPublicDataset(loadFixture()), id);
  mapCafeName = profile?.name ?? "";
  if (mapCafePath !== "" && profile !== null) {
    GOOD[mapCafePath] = {
      status: 200,
      url: `${ORIGIN}${mapCafePath}`,
      body: mapCafeBody(profile.name),
    };
  }
});

describe("criterion 1: the smoke script and its npm scripts", () => {
  interface PackageJson {
    scripts?: Record<string, string>;
  }
  const scripts = (): Record<string, string> =>
    (JSON.parse(readWeb("package.json")) as PackageJson).scripts ?? {};

  it("package.json has a smoke script that runs scripts/smoke.mjs", () => {
    expect(scripts().smoke?.trim()).toMatch(
      /^node (\.\/)?scripts\/smoke\.mjs$/,
    );
  });

  it("checkPage rejects a page that returns 500 (fake response)", () => {
    expect(
      smoke.checkPage(
        CAFES,
        variant(CAFES, { status: 500, body: html("Internal Server Error") }),
      ).length,
    ).toBeGreaterThan(0);
  });

  it("sweep: every page fails its check when it returns 500, even with the expected text", () => {
    const passed = smoke.PAGES.map((page) => page.path).filter(
      (path) =>
        smoke.checkPage(path, variant(path, { status: 500 })).length === 0,
    );
    expect(passed).toEqual([]);
  });

  it("sweep: every page passes its check with a good response", () => {
    const failures = smoke.PAGES.map((page) => page.path).flatMap((path) =>
      smoke
        .checkPage(path, variant(path, {}))
        .map((problem) => `${path}: ${problem}`),
    );
    expect(failures).toEqual([]);
  });
});

describe("criterion 2: what the smoke run asserts", () => {
  // Amended by task 174 (was "exactly the seven pages"): task 174's
  // criterion 7 adds /map and /map?show=all&cafe=<a fixture id>.
  // Amended by task 284: adds the example search of the home page.
  // Amended by task 307: adds the owner's cafe page, found and not found.
  // Amended by task 410: adds the design samples.
  // Amended by task 452: another search, and an old link to the home page.
  // Amended by task 455: the search with outlets again, and a chip.
  it("fetches exactly the seven pages the spec lists, plus the two map pages of task 174, the search of task 284, the owner pages of task 307 and the design samples of task 410", () => {
    expect(mapCafePath, "a /map?show=all&cafe=<id> page").not.toBe("");
    expect([...smoke.PAGES.map((page) => page.path)].sort()).toEqual(
      [
        HOME,
        SEARCH,
        CHIP_ON,
        OLD_LINK,
        CAFES,
        CAFE,
        MISSING,
        ADMIN_CAFE,
        ADMIN_MISSING,
        CONFLICTS,
        EXPLORE,
        WIFI_BAR,
        MAP,
        mapCafePath,
        DESIGN,
      ].sort(),
    );
  });

  it("task 410, criterion 8: /admin/design must be 200 and be the samples", () => {
    expect(smoke.checkPage(DESIGN, GOOD[DESIGN]!)).toEqual([]);
    for (const change of [
      { status: 404 },
      { status: 500 },
      { body: html("<h1>Cafes</h1>") },
      { body: "" },
    ]) {
      expect(
        smoke.checkPage(DESIGN, variant(DESIGN, change)).length,
        JSON.stringify(change),
      ).toBeGreaterThan(0);
    }
  });

  it("task 174: the map cafe page names an eligible fixture cafe", () => {
    expect(mapCafeName, mapCafePath).not.toBe("");
  });

  it("task 174: /map and the map cafe page must be 200", () => {
    for (const path of [MAP, mapCafePath]) {
      expect(smoke.checkPage(path, variant(path, {})), path).toEqual([]);
      for (const status of [404, 500]) {
        expect(
          smoke.checkPage(path, variant(path, { status })).length,
          `${path} ${status}`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it("task 174: the map cafe page fails when it says Cafe not found instead of the cafe", () => {
    const body = html(
      '<h1>Map</h1><p>38 cafes</p><a href="/map">Show work-friendly only</a><p>Cafe not found</p>',
    );
    expect(
      smoke.checkPage(mapCafePath, variant(mapCafePath, { body })).length,
    ).toBeGreaterThan(0);
  });

  // Amended by task 284 (was: "/" must end at /cafes).
  it("/ must end at / and contain its h1", () => {
    expect(smoke.checkPage(HOME, GOOD[HOME]!)).toEqual([]);
    for (const url of ["/cafes", "/explore", "/cafes-old"]) {
      expect(
        smoke.checkPage(HOME, variant(HOME, { url: `${ORIGIN}${url}` })).length,
        url,
      ).toBeGreaterThan(0);
    }
    expect(
      smoke.checkPage(HOME, variant(HOME, { body: html("<h1>Cafes</h1>") }))
        .length,
    ).toBeGreaterThan(0);
  });

  // Amended by task 455 (was: the search fails without "Devocion").
  it("task 455, criterion 7: the search must say that nothing matches", () => {
    const good = GOOD[SEARCH]!;
    expect(smoke.checkPage(SEARCH, good)).toEqual([]);
    for (const change of [
      { status: 500 },
      { body: good.body.replace(NO_MATCH, "") },
      { body: homeBody(EXAMPLE_TEXT, ["Devocion", "Bright Side"]) },
    ]) {
      expect(
        smoke.checkPage(SEARCH, variant(SEARCH, change)).length,
      ).toBeGreaterThan(0);
    }
  });

  it("task 455, criterion 7: the chip must have a cafe with Wi-Fi", () => {
    const good = GOOD[CHIP_ON]!;
    expect(smoke.checkPage(CHIP_ON, good)).toEqual([]);
    for (const change of [
      { status: 404 },
      // The home page as if the chip did nothing.
      { body: homeBody("", ["787 Coffee", "Kona Coffee Roasters"]) },
      { body: homeBody("", []) },
    ]) {
      expect(
        smoke.checkPage(CHIP_ON, variant(CHIP_ON, change)).length,
      ).toBeGreaterThan(0);
    }
  });

  it("task 452, criterion 6: the old link must stay at the home page", () => {
    expect(smoke.checkPage(OLD_LINK, GOOD[OLD_LINK]!)).toEqual([]);
    for (const change of [{ status: 404 }, { body: html("<h1>Map</h1>") }]) {
      expect(
        smoke.checkPage(OLD_LINK, variant(OLD_LINK, change)).length,
      ).toBeGreaterThan(0);
    }
  });

  it('/cafes must be 200 and contain "cafes"', () => {
    expect(
      smoke.checkPage(CAFES, variant(CAFES, { body: "<h1>Explore</h1>" }))
        .length,
    ).toBeGreaterThan(0);
    expect(
      smoke.checkPage(CAFES, variant(CAFES, { status: 404 })).length,
    ).toBeGreaterThan(0);
  });

  it.each([CAFE, ADMIN_CAFE])(
    '%s must be 200 and contain the cafe\'s name and "outlets"',
    (path) => {
      expect(smoke.checkPage(path, GOOD[CAFE]!)).toEqual([]);
      expect(
        smoke.checkPage(path, variant(CAFE, { status: 404 })).length,
      ).toBeGreaterThan(0);
      expect(
        smoke.checkPage(
          path,
          variant(CAFE, {
            body: html(`<h1>${CAFE_739_NAME}</h1><dt>wifi</dt>`),
          }),
        ).length,
      ).toBeGreaterThan(0);
      expect(
        smoke.checkPage(
          path,
          variant(CAFE, {
            body: html("<h1>Some other cafe</h1><dt>outlets</dt>"),
          }),
        ).length,
      ).toBeGreaterThan(0);
    },
  );

  it("task 311: /cafes/739 with the owner page in its place fails", () => {
    expect(smoke.checkPage(CAFE, GOOD[CAFE]!)).toEqual([]);
    expect(
      smoke.checkPage(CAFE, variant(CAFE, { body: GOOD[ADMIN_CAFE]!.body }))
        .length,
    ).toBeGreaterThan(0);
  });

  it("task 461: /cafes/739 with the page before the sheet fails", () => {
    const body = html(
      `<a href="/">Back to the search</a><h1>${CAFE_739_NAME}</h1><p>Manhattan 10016</p><h2>Working here</h2><span>Wi-Fi</span><span>Reports vary on outlets</span><p>No info yet on noise or seating.</p><h2>Find it</h2><address>450 PARK AVENUE SOUTH</address><a href="https://felixroastingco.com">felixroastingco.com</a>`,
    );
    expect(
      smoke.checkPage(CAFE, variant(CAFE, { body })).length,
    ).toBeGreaterThan(0);
  });

  it.each([CAFE, ADMIN_CAFE])(
    "%s with only the start of the name fails",
    (path) => {
      expect(
        smoke.checkPage(
          path,
          variant(CAFE, {
            body: html("<h1>FELIX ROASTING</h1><dt>outlets</dt>"),
          }),
        ).length,
      ).toBeGreaterThan(0);
    },
  );

  it.each([MISSING, ADMIN_MISSING])("%s must be 404", (path) => {
    expect(smoke.checkPage(path, GOOD[MISSING]!)).toEqual([]);
    expect(
      smoke.checkPage(path, variant(path, { status: 200 })).length,
    ).toBeGreaterThan(0);
    expect(
      smoke.checkPage(path, variant(path, { status: 500 })).length,
    ).toBeGreaterThan(0);
  });

  // Amended by task 240 (was: the status only).
  it("task 240: the not-found page has a heading that is the same in HTML and script data", () => {
    expect(missingHeading, "h1 of src/app/not-found.tsx").not.toBe("");
    // checkPage matches raw text, and these characters are escaped in it.
    expect(missingHeading).not.toMatch(/[&<>"'\\]/);
  });

  it.each([
    ["an empty body", ""],
    ["the shell alone", html("")],
    [
      "Next's own 404 page",
      html("<h1>404</h1><h2>This page could not be found.</h2>"),
    ],
    ["another page's heading", html("<h1>All cafes</h1>")],
  ])("task 240: /cafes/999999 with %s fails", (_label, body) => {
    expect(
      smoke.checkPage(MISSING, variant(MISSING, { body })).length,
    ).toBeGreaterThan(0);
  });

  it("task 240: /cafes/999999 passes with the heading as plain HTML too", () => {
    expect(missingHeading).not.toBe("");
    const body = html(`<h1>${missingHeading}</h1>`);
    expect(smoke.checkPage(MISSING, variant(MISSING, { body }))).toEqual([]);
  });

  it.each(LABELS)('/conflicts without the tab label "%s" fails', (label) => {
    const body = html(
      LABELS.filter((item) => item !== label)
        .map((item) => `<button>${item}</button>`)
        .join(""),
    );
    expect(
      smoke.checkPage(CONFLICTS, variant(CONFLICTS, { body })).length,
    ).toBeGreaterThan(0);
  });

  it("/conflicts passes with the labels as the real page renders them", () => {
    // Captured from `next start` on the fixture (2026-12-09): capitalised,
    // each followed by a React text separator and a count.
    const body = html(
      [
        '<a href="/conflicts">Attribute disagreement<!-- --> <span>11</span></a>',
        '<a href="/conflicts?tab=identity_doubt">Identity doubt<!-- --> <span>40</span></a>',
        '<a href="/conflicts?tab=newer_contradicts_older">Newer contradicts older<!-- --> <span>10</span></a>',
      ].join(""),
    );
    expect(smoke.checkPage(CONFLICTS, variant(CONFLICTS, { body }))).toEqual(
      [],
    );
  });

  it("/conflicts must be 200", () => {
    expect(
      smoke.checkPage(CONFLICTS, variant(CONFLICTS, { status: 404 })).length,
    ).toBeGreaterThan(0);
  });

  it("/explore must be 200", () => {
    expect(smoke.checkPage(EXPLORE, GOOD[EXPLORE]!)).toEqual([]);
    expect(
      smoke.checkPage(EXPLORE, variant(EXPLORE, { status: 404 })).length,
    ).toBeGreaterThan(0);
  });

  it('the bar=wifi page must be 200 and contain "wifi:"', () => {
    expect(smoke.checkPage(WIFI_BAR, GOOD[WIFI_BAR]!)).toEqual([]);
    expect(
      smoke.checkPage(WIFI_BAR, variant(WIFI_BAR, { status: 404 })).length,
    ).toBeGreaterThan(0);
  });

  it('the bar=wifi page with "wifi" but never "wifi:" fails', () => {
    const body = html("<p>wifi</p><p>wifi_password_required: 4</p>");
    expect(
      smoke.checkPage(WIFI_BAR, variant(WIFI_BAR, { body })).length,
    ).toBeGreaterThan(0);
  });

  it("an empty body fails every page that expects text", () => {
    for (const path of [HOME, SEARCH, CAFES, CAFE, CONFLICTS, WIFI_BAR]) {
      expect(
        smoke.checkPage(path, variant(path, { body: "" })).length,
        path,
      ).toBeGreaterThan(0);
    }
  });
});

/** Resolves true if something accepts a connection on the port. */
function listening(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    socket.setTimeout(2000);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => resolve(false));
  });
}

describe("criteria 1 and 3: the real smoke run", () => {
  const hasEnvLocal = existsSync(webPath(".env.local"));

  it.skipIf(hasEnvLocal)(
    "exits 0 with no Supabase variables usable, and leaves no server listening on its port",
    async () => {
      // Hostile parent environment: the script must force the fixture and
      // remove the Supabase variables itself.
      // Vitest's own variables (NODE_ENV=test among them) are dropped so the
      // child behaves as it would from a shell.
      const dropped = new Set([
        "NODE_OPTIONS",
        "NODE_ENV",
        "VITEST",
        "VITEST_POOL_ID",
        "VITEST_WORKER_ID",
      ]);
      const env = {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            (entry): entry is [string, string] =>
              entry[1] !== undefined && !dropped.has(entry[0]),
          ),
        ),
        CAFE_DATA_SOURCE: "supabase",
        SUPABASE_URL: "https://example.invalid",
        SUPABASE_SERVER_KEY: "not-a-real-key",
      } as unknown as NodeJS.ProcessEnv;

      const result = await new Promise<{ code: number | null; output: string }>(
        (resolve, reject) => {
          const child = spawn(process.execPath, ["scripts/smoke.mjs"], {
            cwd: webPath(),
            env,
            stdio: ["ignore", "pipe", "pipe"],
          });
          let output = "";
          child.stdout.on(
            "data",
            (chunk: Buffer) => (output += chunk.toString()),
          );
          child.stderr.on(
            "data",
            (chunk: Buffer) => (output += chunk.toString()),
          );
          child.once("error", reject);
          // "exit", not "close": a server left running would hold the pipes
          // open and turn a leak into a five-minute timeout.
          child.once("exit", (code) => {
            child.stdout.destroy();
            child.stderr.destroy();
            resolve({ code, output });
          });
        },
      );

      expect(result.code, result.output.slice(-3000)).toBe(0);

      const ports = [
        ...new Set(
          [...result.output.matchAll(/(?:localhost|127\.0\.0\.1):(\d{2,5})/g)]
            .map((match) => Number(match[1]))
            .filter((port) => port > 0 && port < 65536),
        ),
      ];
      expect(
        ports.length,
        "the smoke output should name the port it used",
      ).toBeGreaterThan(0);
      for (const port of ports) {
        expect(await listening(port, "127.0.0.1"), `port ${port}`).toBe(false);
        expect(await listening(port, "localhost"), `port ${port}`).toBe(false);
      }
    },
    300_000,
  );
});

describe("criterion 7: npm test runs the unit tests and then the smoke run", () => {
  it("the test script is `vitest run && node scripts/smoke.mjs`", () => {
    const pkg = JSON.parse(readWeb("package.json")) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.test?.replace(/\s+/g, " ").trim()).toBe(
      "vitest run && node scripts/smoke.mjs",
    );
  });

  const base = forkPoint();
  it.skipIf(base === null)(
    "factory/nyc-cafe-web/config.json is unchanged from main",
    () => {
      expect(
        gitStatus(
          "diff",
          "--quiet",
          base ?? "",
          "--",
          "factory/nyc-cafe-web/config.json",
        ),
      ).toBe(0);
    },
  );
});

/** The hrefs of a page's links, as the browser reads them. */
const hrefsIn = (page: string): string[] =>
  [...page.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((match) =>
    match[1]!.replaceAll("&amp;", "&"),
  );

/** The primitives of `src/components/ui/` a page's HTML does not show. */
const missingSamples = (page: string): string[] =>
  [
    "badge",
    "button",
    "card",
    "input",
    "native-select",
    "select-trigger",
    "table",
    "tabs",
  ].filter((name) => !page.includes(`data-slot="${name}"`));

interface App {
  origin: string;
  /** What the server has written to its log so far (task 336). */
  log: () => string;
  stop: () => Promise<void>;
}

/** `next start` on the build the smoke run left, with this data source. */
async function startApp(source: string): Promise<App> {
  if (!existsSync(webPath(".next", "BUILD_ID"))) {
    throw new Error("No build in web/.next: run the whole file");
  }
  const port = await new Promise<number>((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const free = typeof address === "object" ? address?.port : undefined;
      probe.close(() =>
        free === undefined ? reject(new Error("no port")) : resolve(free),
      );
    });
  });
  const env: Record<string, string | undefined> = {
    ...process.env,
    CAFE_DATA_SOURCE: source,
    NODE_ENV: "production",
  };
  delete env.SUPABASE_URL;
  delete env.SUPABASE_SERVER_KEY;
  const server: ChildProcess = spawn(
    process.execPath,
    [
      webPath("node_modules", "next", "dist", "bin", "next"),
      "start",
      "--port",
      String(port),
      "--hostname",
      "127.0.0.1",
    ],
    {
      cwd: webPath(),
      env: env as NodeJS.ProcessEnv,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  for (const stream of [server.stdout, server.stderr]) {
    stream?.on("data", (chunk: Buffer) => (output += chunk.toString()));
  }
  const stop = async (): Promise<void> => {
    if (server.exitCode !== null) return;
    const exited = new Promise((resolve) => server.once("exit", resolve));
    server.kill("SIGTERM");
    const timer = setTimeout(() => server.kill("SIGKILL"), 5000);
    await exited;
    clearTimeout(timer);
  };
  const deadline = Date.now() + 30_000;
  while (!(await listening(port, "127.0.0.1"))) {
    if (server.exitCode !== null || Date.now() > deadline) {
      await stop();
      throw new Error(`next start did not come up on port ${port}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return { origin: `http://127.0.0.1:${port}`, log: () => output, stop };
}

// Task 240, criteria 3 and 5, on the real server. An unknown address arrives as
// full HTML. `/cafes/999999` does not (see `missingBody`): only its status and
// its heading can be read here, and the drawn page needs a browser.
describe.skipIf(existsSync(webPath(".env.local")))(
  "task 240: the built app's shell and not-found page",
  () => {
    let app: App | undefined;
    let origin = "";

    beforeAll(async () => {
      app = await startApp("fixture");
      origin = app.origin;
    }, 60_000);

    afterAll(async () => {
      await app?.stop();
    }, 15_000);

    async function open(
      path: string,
    ): Promise<{ status: number; page: string }> {
      const response = await fetch(`${origin}${path}`);
      const page = (await response.text()).replace(
        /<script\b[\s\S]*?<\/script>|<!--[\s\S]*?-->/g,
        "",
      );
      return { status: response.status, page };
    }

    const part = (page: string, tag: string): string =>
      new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`).exec(page)?.[0] ?? "";

    it.each(["/nope", "/nope/deeper", "/cafes/739/extra", "/caf%C3%A9"])(
      "criterion 5: %s answers 404 with the site header, an h1 and a link to /",
      async (path) => {
        const { status, page } = await open(path);
        expect(status).toBe(404);
        expect(part(page, "header")).toContain("NYC Cafe Finder");
        // Amended by task 336 (was: the owner's links and source label).
        expect(hrefsIn(part(page, "header"))).toEqual(["/"]);
        expect(page.match(/<h1\b/g)).toHaveLength(1);
        expect(part(page, "main")).toContain("<h1");
        expect(part(page, "main")).toMatch(/<a\b[^>]*href="\/"/);
        expect(hrefsIn(part(page, "footer"))).toEqual(["/cafes"]);
        expect(ownerWordsIn(plainText(page))).toEqual([]);
      },
      30_000,
    );

    it("task 284, criterion 1: / answers 200 itself, with the search form", async () => {
      const response = await fetch(`${origin}/`, { redirect: "manual" });
      expect(response.status).toBe(200);
      const { page } = await open("/");
      expect(page.match(/<h1\b/g)).toHaveLength(1);
      const form = part(part(page, "main"), "form");
      expect(form).toMatch(/<form\b[^>]*action="\/"/);
      expect(form).toMatch(/<input\b[^>]*name="q"/);
      expect(part(page, "title")).not.toMatch(/viewer/i);
      const description = /<meta name="description"[^>]*>/.exec(page)?.[0];
      expect(description).toMatch(/cafe/i);
      expect(description).not.toMatch(/read-only|viewer/i);
    }, 30_000);

    it("task 284, criterion 6: a script in the search is served as text", async () => {
      const q = "</script><script>alert(284)</script>";
      const response = await fetch(`${origin}/?q=${encodeURIComponent(q)}`);
      expect(response.status).toBe(200);
      const raw = await response.text();
      expect(raw).toContain(HOME_H1);
      expect(raw).not.toContain("<script>alert(284)");
    }, 30_000);

    it("task 284, criterion 8: no quote is served, not even in the script data", async () => {
      const quotes = loadFixture().mentions.flatMap(({ attributes }) =>
        Object.values(attributes).flatMap(({ evidence }) => evidence ?? []),
      );
      expect(quotes.length).toBeGreaterThan(50);
      for (const path of [HOME, SEARCH]) {
        const raw = await (await fetch(`${origin}${path}`)).text();
        expect(raw, path).toContain(HOME_H1);
        // A quote may be escaped in the script data, so its longest plain run
        // of letters and spaces is looked for.
        const leaked = quotes.filter((quote) => {
          const [run = ""] = (quote.match(/[a-z ]+/gi) ?? []).sort(
            (a, b) => b.length - a.length,
          );
          return run.length >= 12 && raw.includes(run);
        });
        expect(leaked, path).toEqual([]);
      }
    }, 30_000);

    it.each([
      MISSING,
      "/cafes/abc",
      "/cafes/0",
      ADMIN_MISSING,
      "/admin/cafes/0739",
      "/admin/cafes/abc",
      "/admin/cafes/0",
    ])(
      "criterion 5: %s answers 404",
      async (path) => {
        expect((await open(path)).status).toBe(404);
      },
      30_000,
    );

    it.each([
      ["/conflicts", ["/conflicts"]],
      ["/admin/cafes/739", ["/cafes"]],
      ["/nope", []],
    ])(
      "criterion 3: %s is served with %j marked in the header",
      async (path, marked) => {
        const header = part((await open(path)).page, "header");
        const links = header.match(/<a\b[^>]*>/g) ?? [];
        // Amended by task 336 (was: 5): a public page has the name only.
        expect(links).toHaveLength(marked.length === 0 ? 1 : 5);
        expect(
          links
            .filter((link) => link.includes('aria-current="page"'))
            .map((link) => /href="([^"]*)"/.exec(link)?.[1]),
        ).toEqual(marked);
      },
      30_000,
    );

    // ------------------------------------------------------------ task 336

    // Amended by task 452: "/" has no shell; it is read below.
    // Task 461: so has an open cafe; it is read with the tests of task 461.
    it.each(["/cafes/739/extra", "/nothing-here", "/mapping"])(
      "task 336, criteria 2 and 3: %s is served with the visitors' shell and no owner word",
      async (path) => {
        const { page } = await open(path);
        const [header, footer] = [part(page, "header"), part(page, "footer")];
        expect(plainText(header)).toBe("NYC Cafe Finder");
        expect(hrefsIn(header)).toEqual(["/"]);
        expect(hrefsIn(footer)).toEqual(["/cafes"]);
        expect(plainText(footer)).toMatch(/\bOwner$/);
        // Tags apart, so that two texts never make a word together.
        const body = part(page, "body").replace(/<[^>]*>/g, " ");
        expect(body).toContain("NYC Cafe Finder");
        expect(ownerWordsIn(decodeEntities(body))).toEqual([]);
        const description = /<meta name="description"[^>]*>/.exec(page)?.[0];
        expect(description).toBeDefined();
        expect(ownerWordsIn(description!)).toEqual([]);
      },
      30_000,
    );

    it.each([CAFES, ADMIN_CAFE, CONFLICTS, EXPLORE, MAP])(
      "task 336, criterion 4: %s is served with the owner's links and load time",
      async (path) => {
        const { page } = await open(path);
        expect(hrefsIn(part(page, "header"))).toEqual([
          "/",
          CAFES,
          CONFLICTS,
          EXPLORE,
          MAP,
        ]);
        expect(part(page, "header").match(/aria-current="page"/g)).toHaveLength(
          1,
        );
        expect(plainText(part(page, "footer"))).toMatch(
          /fixture\s*loaded \d{4}-\d\d-\d\d \d\d:\d\d UTC/,
        );
      },
      30_000,
    );

    // ------------------------------------------------------------ task 307

    // ------------------------------------------------------------ task 410

    it("task 410, criterion 8: /admin/design answers 200 itself, in the owner's shell", async () => {
      const { page, main, h1s } = await openDirect(DESIGN);
      expect(h1s).toHaveLength(1);
      expect(main).toContain("<h1");
      expect(missingSamples(main)).toEqual([]);
      const header = part(page, "header");
      expect(hrefsIn(header)).toEqual(["/", CAFES, CONFLICTS, EXPLORE, MAP]);
      expect(header).not.toContain("aria-current");
    }, 30_000);

    it("task 410, criterion 8: no page links to /admin/design", async () => {
      const paths = smoke.PAGES.map(({ path }) => path).filter(
        (path) => path !== DESIGN,
      );
      expect(paths.length).toBeGreaterThan(10);
      for (const path of [...paths, "/nothing-here"]) {
        const { page } = await open(path);
        expect(
          hrefsIn(page).filter((href) => href.includes(DESIGN)),
          path,
        ).toEqual([]);
      }
    }, 30_000);

    it("task 410, criteria 7 and 8: the served styles stop motion and have every sample's classes", async () => {
      const { page, main } = await openDirect(DESIGN);
      const sheets = (page.match(/<link\b[^>]*>/g) ?? [])
        .filter((link) => link.includes('rel="stylesheet"'))
        .map((link) => /href="([^"]*)"/.exec(link)![1]!);
      expect(sheets).not.toEqual([]);
      const css = (
        await Promise.all(
          sheets.map(async (href) =>
            (await fetch(new URL(decodeEntities(href), origin))).text(),
          ),
        )
      ).join("\n");
      expect(movesWhenReduced(css)).toEqual([]);
      // A class put together in code ("bg-" + name) is never compiled, and the
      // sample would be drawn without its colour.
      const names = [...main.matchAll(/\bclass="([^"]*)"/g)]
        .flatMap(([, text]) => text!.split(/\s+/))
        .filter((name) =>
          /^(?:bg|text|border|rounded|shadow)-[a-z\d-]+$/.test(name),
        );
      expect(names.length).toBeGreaterThan(20);
      expect(
        [...new Set(names)].filter(
          (name) => !new RegExp(`\\.${name}(?![\\w-])`).test(css),
        ),
      ).toEqual([]);
    }, 30_000);

    it("task 307, criterion 1: /admin/cafes/739 answers 200 itself, with the marks, conflicts, quotes and Mentions", async () => {
      const response = await fetch(`${origin}${ADMIN_CAFE}`, {
        redirect: "manual",
      });
      expect(response.status).toBe(200);
      const main = part((await open(ADMIN_CAFE)).page, "main");
      for (const text of [
        CAFE_739_NAME,
        "Category",
        "Work friendly",
        "Match exclude",
        "Conflicts",
        "Why work friendly",
        "Mentions",
      ]) {
        expect(main, text).toContain(text);
      }
      expect(main).toContain("<blockquote");
      expect(main).not.toContain("Evidence by source");
      const links = hrefsIn(main);
      expect(links).toContain("/cafes");
      expect(links.filter((href) => /\/cafes\/\d/.test(href))).toEqual([
        ADMIN_CAFE,
        `${ADMIN_CAFE}?view=source`,
      ]);
    }, 30_000);

    it("task 307, criterion 1: /admin/cafes/739?view=source is the by-source view", async () => {
      const { status, page } = await open(`${ADMIN_CAFE}?view=source`);
      expect(status).toBe(200);
      expect(page).toContain("Evidence by source");
      expect(page).not.toContain("Why work friendly");
    }, 30_000);

    it.each([
      "/cafes/abc",
      "/cafes/0739",
      "/cafes/0739?view=source",
      "/cafes/0",
      "/cafes/-739",
      "/cafes/739.0",
      "/cafes/%2F%2Fexample.test",
      "/cafes/739%2F..%2F..",
      "/cafes/%EF%BC%97%EF%BC%93%EF%BC%99", // Full-width 739.
      // Task 311: unknown, and the match-excluded cafes of the fixture.
      MISSING,
      "/cafes/37",
      "/cafes/45",
      "/cafes/49",
      "/cafes/268",
    ])(
      "task 307, criterion 3: %s answers 404 without a redirect",
      async (path) => {
        const response = await fetch(`${origin}${path}`, {
          redirect: "manual",
        });
        expect(response.status).toBe(404);
        expect(response.headers.get("location")).toBeNull();
      },
      30_000,
    );

    it.each([
      "/cafes",
      "/conflicts",
      "/conflicts?tab=attribute_disagreement",
      "/conflicts?tab=identity_doubt",
      "/conflicts?tab=newer_contradicts_older",
      "/explore?bar=Brooklyn",
      WIFI_BAR,
    ])(
      "task 307, criterion 4: every cafe link of %s goes to the owner page",
      async (path) => {
        const cafes = hrefsIn((await open(path)).page).filter((href) =>
          /\/cafes\/[^?]/.test(href),
        );
        expect(cafes).not.toEqual([]);
        expect(
          cafes.filter((href) => !/^\/admin\/cafes\/[1-9]\d*$/.test(href)),
        ).toEqual([]);
      },
      30_000,
    );

    it("task 307, criterion 4: the home search links to /cafes/<id> and never to /admin", async () => {
      const links = hrefsIn((await open(PLACE)).page);
      expect(
        links.filter((href) => /^\/cafes\/[1-9]\d*$/.test(href)),
      ).not.toEqual([]);
      expect(links.filter((href) => href.includes("/admin"))).toEqual([]);
    }, 30_000);

    // ------------------------------------------------------------ task 452

    it.each([HOME, PLACE, CHIP_ON, OLD_LINK, "/?q=devocion", "/?q=zzyzx"])(
      "task 452, criteria 1, 4 and 6: %s has rows, the form and no shell",
      async (path) => {
        const response = await fetch(`${origin}${path}`, {
          redirect: "manual",
        });
        expect(response.status).toBe(200);
        const raw = await response.text();
        // The script data too, not only what is drawn.
        expect(raw).not.toMatch(/no info on/i);
        const { page } = await open(path);
        const main = part(page, "main");
        expect(page.match(/<h1\b/g)).toHaveLength(1);
        expect(main).toContain(HOME_H1);
        expect(main).toMatch(/<form\b[^>]*action="\/"/);
        expect(main).toMatch(/<input\b[^>]*name="q"/);
        const rows = hrefsIn(main).filter((href) =>
          /^\/cafes\/[1-9]\d*$/.test(href),
        );
        expect(rows.length).toBeGreaterThanOrEqual(2);
        expect(new Set(rows).size).toBe(rows.length);
        expect(page).not.toMatch(/<footer\b/);
        const body = part(page, "body").replace(/<[^>]*>/g, " ");
        expect(body).not.toContain("NYC Cafe Finder");
        expect(ownerWordsIn(decodeEntities(body))).toEqual([]);
        const description = /<meta name="description"[^>]*>/.exec(page)?.[0];
        expect(ownerWordsIn(description!)).toEqual([]);
      },
      30_000,
    );

    it("task 452, criterion 2: /?q=devocion serves exactly the two", async () => {
      const main = part((await open("/?q=devocion")).page, "main");
      expect(hrefsIn(main).filter((href) => /^\/cafes\/\d/.test(href))).toEqual(
        ["/cafes/611", "/cafes/608"],
      );
    }, 30_000);

    it("task 455, criteria 6 and 7: the search and the chip, as served", async () => {
      const read = async (path: string) => {
        const { status, page } = await open(path);
        expect(status, path).toBe(200);
        expect(page, path).not.toMatch(/no info on|closed/i);
        const main = part(page, "main");
        const rows = hrefsIn(main).filter((href) => /^\/cafes\/\d/.test(href));
        const on = [...main.matchAll(/<button\b[^>]*data-slot="chip"[^>]*>/g)];
        const pressed = on.filter(([tag]) => /aria-pressed="true"/.test(tag));
        return { main: decodeEntities(main), rows, pressed: pressed.length };
      };
      const search = await read(SEARCH);
      expect(search.rows).toEqual([]);
      expect(search.main).toContain(NO_MATCH);
      expect(search.pressed).toBe(3);
      const wifi = await read(CHIP_ON);
      expect(wifi.rows).toEqual(
        [2562, 417, 608, 3194, 739].map((id) => `/cafes/${id}`),
      );
      expect(wifi.pressed).toBe(1);
      const open_ = await read("/?with=open");
      expect(open_.rows).toEqual((await read(HOME)).rows);
      expect(open_.main).toContain("We have no opening hours yet");
    }, 30_000);

    // ------------------------------------------------------------ task 311

    /** A page that must answer 200 itself, raw and without its scripts. */
    async function openDirect(path: string) {
      const response = await fetch(`${origin}${path}`, { redirect: "manual" });
      expect(response.status, path).toBe(200);
      const raw = await response.text();
      const page = raw.replace(
        /<script\b[\s\S]*?<\/script>|<!--[\s\S]*?-->/g,
        "",
      );
      const h1s = page.match(/<h1\b[\s\S]*?<\/h1>/g) ?? [];
      return { raw, page, main: part(page, "main"), h1s: h1s.map(plainText) };
    }

    // ------------------------------------------------------------ task 461
    // The sheet over the map took the place of task 311's page, whose tests of
    // /cafes/611, /cafes/739 and every fixture cafe were here.

    /** The parts of a served cafe: its one sheet, and what is around it. */
    async function openSheet(path: string) {
      const served = await openDirect(path);
      const sheets = served.main.match(/<section\b[^>]*data-slot="sheet"/g);
      expect(sheets, `${path}: one sheet`).toHaveLength(1);
      return { ...served, text: plainText(served.main.replace(/</g, " <")) };
    }

    it("task 461, criterion 2: /cafes/739 is whole without scripts", async () => {
      const { raw, page, main, h1s, text } = await openSheet(CAFE);
      expect(h1s).toEqual([SHEET_739_NAME]);
      for (const part of [
        "Midtown",
        "Directions",
        "Website",
        "Good to know",
        "Reports vary on outlets",
        "450 Park Avenue South, Manhattan, NY 10016",
        "Open in Apple Maps",
      ]) {
        expect(text, part).toContain(part);
      }
      expect(page).not.toMatch(/<footer\b/);
      expect(part(page, "body").replace(/<[^>]*>/g, " ")).not.toContain(
        "NYC Cafe Finder",
      );
      expect(part(page, "body")).not.toMatch(
        /mention|evidence|no info on|\/admin/i,
      );
      expect(raw).not.toMatch(/no info on/i);
      for (const host of [
        "https://www.google.com/maps/dir/",
        "https://felixroastingco.com",
        "https://maps.apple.com/",
      ]) {
        const link = (main.match(/<a\b[^>]*>/g) ?? []).filter((tag) =>
          tag.includes(`href="${host}`),
        );
        expect(link, host).toHaveLength(1);
        expect(link[0]).toContain('target="_blank"');
        expect(link[0]).toContain('rel="noopener noreferrer"');
      }
    }, 30_000);

    it("task 461, criterion 3: /cafes/2210 has the quiet line and no heading for facts", async () => {
      const { text } = await openSheet("/cafes/2210");
      expect(text).toContain(
        "Not enough info yet to say what it is like to work here.",
      );
      expect(text).not.toContain("Good to know");
    }, 30_000);

    it("task 463, criteria 1 and 2: 608 is served with its summary, likes and complaints, in order", async () => {
      const { text } = await openSheet("/cafes/608");
      const parts = [
        "Devocion",
        "Flatiron",
        "A bright coffee shop with plants and couches.",
        "Directions",
        "What people like",
        "Laptop friendly",
        "What people complain about",
        "Limited seating",
        "Address",
      ];
      const places = parts.map((part) => text.indexOf(part));
      expect(places, text).not.toContain(-1);
      expect(places).toEqual([...places].sort((a, b) => a - b));
      expect(text).not.toContain("Not enough info");
    }, 30_000);

    it.each(["/cafes/287", "/cafes/568"])(
      "task 463, criterion 2: %s has its facts and one quiet line",
      async (path) => {
        const { text } = await openSheet(path);
        expect(text).toContain("Good to know");
        expect(text.split("Not enough info")).toHaveLength(2);
        expect(text).toContain("Not enough info yet for a summary.");
        expect(text).not.toMatch(/What people/);
      },
      30_000,
    );

    it("task 461, criterion 7: the title and description of /cafes/611", async () => {
      const { page } = await openSheet("/cafes/611");
      expect(plainText(part(page, "title"))).toBe("Devocion | NYC Cafe Finder");
      const description = /<meta name="description" content="([^"]*)"/.exec(
        page,
      )?.[1];
      expect(description).toContain("148 Grand Street");
    }, 30_000);

    it("task 461, criteria 2 and 7: every eligible fixture cafe is served with its title and no quote, source or owner link", async () => {
      const data = loadFixture();
      const secrets = secretsOf(data);
      expect(secrets.length).toBeGreaterThan(100);
      const cafes = data.cafes.filter((cafe) => cafe.match_exclude === null);
      expect(cafes.length).toBeGreaterThan(40);
      for (const { id, name } of cafes) {
        const { raw, page, main, h1s } = await openSheet(`/cafes/${id}`);
        const about = `cafe ${id}`;
        const shown = displayName(name);
        expect(h1s, about).toEqual([shown]);
        expect(plainText(part(page, "title")), about).toBe(
          `${shown} | NYC Cafe Finder`,
        );
        const description = /<meta name="description" content="([^"]*)"/.exec(
          page,
        )?.[1];
        expect(decodeEntities(description ?? ""), about).toContain(shown);
        const everything = everythingServed(raw);
        // The script data was read, not only the HTML.
        expect(everything.split(shown).length, about).toBeGreaterThan(4);
        expect(leakedIn(everything, secrets), about).toEqual([]);
        // Task 463, criterion 4: the script data too.
        expect(everything, about).not.toMatch(
          /no info on|\bclosed\b|\bno (?:score|photos?|hours)\b|\b\d+ of \d+ mentions?\b/i,
        );
        expect(main, about).not.toMatch(/conflict|mention|evidence/i);
        expect(
          hrefsIn(main).filter((href) => href.includes("/admin")),
          about,
        ).toEqual([]);
      }
    }, 60_000);

    it.each([MISSING, "/cafes/abc", "/cafes/37"])(
      "task 461, criterion 6: %s answers 404 with today's page",
      async (path) => {
        const response = await fetch(`${origin}${path}`);
        expect(response.status).toBe(404);
        expect(everythingServed(await response.text())).toContain(
          "Nothing at this address",
        );
      },
      30_000,
    );

    it("task 461, criterion 6: /cafes still has the owner's header and list", async () => {
      const { page, main } = await openDirect(CAFES);
      expect(hrefsIn(part(page, "header"))).toContain(CONFLICTS);
      expect(main).toContain("<table");
      expect(main).not.toContain('data-slot="sheet"');
    }, 30_000);

    // Read from the built app at 212bea8, before the route group.
    it.each([
      [SEARCH, []],
      [CHIP_ON, [2562, 417, 608, 3194, 739]],
      [HOME, [20, 1049, 142, 463, 1987]],
      [PLACE, [611, 2562, 287, 1172, 1234, 2210]],
      ["/?q=devocion&with=outlets", [611]],
    ] as [string, number[]][])(
      "task 461, criterion 8: %s has the same first rows as before",
      async (path, ids) => {
        const { main, h1s } = await openDirect(path);
        expect(h1s).toEqual([HOME_H1]);
        expect(
          hrefsIn(main).filter((href) => /^\/cafes\/\d/.test(href)),
        ).toEqual(ids.map((id) => `/cafes/${id}`));
      },
      30_000,
    );

    it("task 311, criterion 5: the reading above does find quotes on the owner page", async () => {
      const raw = await (await fetch(`${origin}${ADMIN_CAFE}`)).text();
      expect(
        leakedIn(everythingServed(raw), secretsOf(loadFixture())).length,
      ).toBeGreaterThan(2);
    }, 30_000);

    // On the sheet: the home's line on opening hours is not part of it.
    it("task 312, criterion 5: no eligible fixture cafe is served an image or a word on photos or hours", async () => {
      for (const { id, match_exclude } of loadFixture().cafes) {
        if (match_exclude !== null) continue;
        const { main } = await openDirect(`/cafes/${id}`);
        expect(main, `cafe ${id}`).not.toMatch(/<(?:img|figure)\b/i);
        expect(plainText(main), `cafe ${id}`).not.toMatch(/photo|hours/i);
      }
    }, 60_000);

    it.each([HOME, PLACE])(
      "task 311, criterion 6: every result link of %s opens that cafe",
      async (path) => {
        const { main } = await openDirect(path);
        const links = [
          ...main.matchAll(
            /<a\b[^>]*href="(\/cafes\/[1-9]\d*)"[^>]*>([\s\S]*?)<\/a>/g,
          ),
        ];
        expect(links.length).toBeGreaterThan(2);
        for (const [, href, name] of links) {
          // Amended by tasks 452 and 461: a row has the display name, then the
          // area; the sheet has the same name.
          const { h1s } = await openDirect(href!);
          expect(h1s, href).toHaveLength(1);
          const shown = decodeEntities(h1s[0]!);
          expect(
            decodeEntities(plainText(name!)).startsWith(shown),
            `${href}: ${plainText(name!)}`,
          ).toBe(true);
        }
      },
      60_000,
    );

    it("task 311, criterion 7: /cafes/739?view=source is the same page", async () => {
      const { main } = await openDirect(CAFE);
      expect(main).toContain("Reports vary on outlets");
      expect((await openDirect(`${CAFE}?view=source`)).main).toBe(main);
    }, 30_000);
  },
);

// Amended by task 336 (was task 311, criterion 8: /cafes/739 shows the setting).
describe.skipIf(existsSync(webPath(".env.local")))(
  "task 336, criterion 5: the built app with a data source that does not exist",
  () => {
    let app: App | undefined;

    beforeAll(async () => {
      app = await startApp("no-such-source");
    }, 60_000);

    afterAll(async () => {
      await app?.stop();
    }, 15_000);

    async function read(path: string) {
      const response = await fetch(`${app!.origin}${path}`, {
        redirect: "manual",
      });
      expect(response.status).toBe(200);
      const raw = await response.text();
      const page = raw.replace(
        /<script\b[\s\S]*?<\/script>|<!--[\s\S]*?-->/g,
        "",
      );
      const main = /<main\b[\s\S]*<\/main>/.exec(page)?.[0] ?? "";
      return { raw, page, main };
    }

    it.each([HOME, "/?q=wifi", CAFE])(
      "%s shows the plain message, and the server logs the detail",
      async (path) => {
        const before = app!.log().length;
        const { raw, page, main } = await read(path);
        // Task 452: the home page has no shell; task 461: nor has a cafe.
        expect(page).not.toMatch(/<header\b[\s\S]*NYC Cafe Finder/);
        // One message, not one of the layout and one of the page (task 461).
        expect(plainText(main).split(PLAIN_PROBLEM)).toHaveLength(2);
        // Not in the script data either, where a client part's props go.
        const everything = everythingServed(raw);
        expect(everything).toContain(PLAIN_PROBLEM);
        expect(everything).not.toMatch(
          /no-such-source|CAFE_DATA_SOURCE|\.env\b/i,
        );
        await vi.waitFor(() => {
          const added = app!.log().slice(before);
          expect(added).toContain("CAFE_DATA_SOURCE");
          expect(added).toContain("no-such-source");
        }, 5000);
      },
      30_000,
    );

    it("task 410, criterion 8: /admin/design is whole without the data", async () => {
      const { page, main } = await read(DESIGN);
      expect(page.match(/<h1\b/g)).toHaveLength(1);
      expect(missingSamples(main)).toEqual([]);
      expect(plainText(main)).not.toMatch(
        /could not load|no-such-source|CAFE_DATA_SOURCE/i,
      );
      expect(plainText(main)).not.toContain(PLAIN_PROBLEM);
    }, 30_000);

    it("/cafes still shows the detail of the setting", async () => {
      const { main } = await read(CAFES);
      expect(main).toContain("could not load its data");
      expect(main).toContain("CAFE_DATA_SOURCE");
      expect(main).toContain("no-such-source");
      expect(plainText(main)).not.toContain(PLAIN_PROBLEM);
    }, 30_000);
  },
);
