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
// The last test runs the real script once (about 15 seconds: one `next build`).
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { toPublicDataset } from "../src/lib/public/data";
import { publicCafeProfile } from "../src/lib/public/profile";
import { baseRef, gitStatus, readWeb, webPath } from "./helpers/repo";
import { loadFixture } from "./helpers/rows";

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
const CAFES = "/cafes";
const CAFE = "/cafes/739";
const MISSING = "/cafes/999999";
const CONFLICTS = "/conflicts";
const EXPLORE = "/explore";
const WIFI_BAR = "/explore?rowSet=mentions&groupBy=attribute&bar=wifi";

// Cafe 739 in web/fixtures/dataset.json (a real row, public inspection data).
const CAFE_739_NAME = "FELIX ROASTING CO.";

const LABELS = [
  "attribute disagreement",
  "identity doubt",
  "newer contradicts older",
];

function html(inner: string): string {
  return `<!DOCTYPE html><html><head><title>NYC Cafe Finder</title></head><body><header><nav>Cafes Conflicts Explore</nav></header><main>${inner}</main></body></html>`;
}

/** A response each page should pass with. */
const GOOD: Record<string, FakeResponse> = {
  [HOME]: {
    status: 200,
    url: `${ORIGIN}/cafes`,
    body: html("<h1>All cafes</h1><p>4,648 cafes</p>"),
  },
  [CAFES]: {
    status: 200,
    url: `${ORIGIN}/cafes`,
    body: html("<h1>All cafes</h1><p>Showing 50 cafes</p>"),
  },
  [CAFE]: {
    status: 200,
    url: `${ORIGIN}${CAFE}`,
    body: html(
      `<h1>${CAFE_739_NAME}</h1><h2>Why work friendly</h2><dt>outlets</dt><dd>yes</dd>`,
    ),
  },
  [MISSING]: {
    status: 404,
    url: `${ORIGIN}${MISSING}`,
    body: html("<h1>Cafe not found</h1>"),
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

// Task 174: the local map adds `/map` and `/map?show=all&cafe=<id>` (any
// eligible fixture cafe; 739 is a good one). The good bodies below hold the
// texts the real page shows; the smoke rules must ask only for texts in them.
const MAP = "/map";
const MAP_CAFE_PATTERN = /^\/map\?show=all&cafe=([1-9][0-9]*)$/;
let mapCafePath = "";
let mapCafeName = "";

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
  it("fetches exactly the seven pages the spec lists, plus the two map pages of task 174", () => {
    expect(mapCafePath, "a /map?show=all&cafe=<id> page").not.toBe("");
    expect([...smoke.PAGES.map((page) => page.path)].sort()).toEqual(
      [
        HOME,
        CAFES,
        CAFE,
        MISSING,
        CONFLICTS,
        EXPLORE,
        WIFI_BAR,
        MAP,
        mapCafePath,
      ].sort(),
    );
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

  it("/ must end at /cafes", () => {
    expect(smoke.checkPage(HOME, GOOD[HOME]!)).toEqual([]);
    expect(
      smoke.checkPage(HOME, variant(HOME, { url: `${ORIGIN}/` })).length,
    ).toBeGreaterThan(0);
    expect(
      smoke.checkPage(HOME, variant(HOME, { url: `${ORIGIN}/explore` })).length,
    ).toBeGreaterThan(0);
  });

  it("/ ending at an address that only starts with /cafes fails", () => {
    expect(
      smoke.checkPage(HOME, variant(HOME, { url: `${ORIGIN}/cafes-old` }))
        .length,
    ).toBeGreaterThan(0);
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

  it('/cafes/739 must be 200 and contain the cafe\'s name and "outlets"', () => {
    expect(smoke.checkPage(CAFE, GOOD[CAFE]!)).toEqual([]);
    expect(
      smoke.checkPage(CAFE, variant(CAFE, { status: 404 })).length,
    ).toBeGreaterThan(0);
    expect(
      smoke.checkPage(
        CAFE,
        variant(CAFE, { body: html(`<h1>${CAFE_739_NAME}</h1><dt>wifi</dt>`) }),
      ).length,
    ).toBeGreaterThan(0);
    expect(
      smoke.checkPage(
        CAFE,
        variant(CAFE, {
          body: html("<h1>Some other cafe</h1><dt>outlets</dt>"),
        }),
      ).length,
    ).toBeGreaterThan(0);
  });

  it("/cafes/739 with only the start of the name fails", () => {
    expect(
      smoke.checkPage(
        CAFE,
        variant(CAFE, {
          body: html("<h1>FELIX ROASTING</h1><dt>outlets</dt>"),
        }),
      ).length,
    ).toBeGreaterThan(0);
  });

  it("/cafes/999999 must be 404", () => {
    expect(smoke.checkPage(MISSING, GOOD[MISSING]!)).toEqual([]);
    expect(
      smoke.checkPage(MISSING, variant(MISSING, { status: 200 })).length,
    ).toBeGreaterThan(0);
    expect(
      smoke.checkPage(MISSING, variant(MISSING, { status: 500 })).length,
    ).toBeGreaterThan(0);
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
    for (const path of [CAFES, CAFE, CONFLICTS, WIFI_BAR]) {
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

  const base = baseRef();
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
