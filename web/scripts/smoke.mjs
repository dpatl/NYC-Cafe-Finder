// Fixture smoke run (task 111): builds the app, starts `next start` on a free
// port against the committed fixture, fetches each page and checks its status
// and one expected text, then stops the server, also on failure.
//
//   npm --prefix web run smoke
//
// Importing this file starts nothing; only running it does.
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NEXT_BIN = path.join(WEB, "node_modules", "next", "dist", "bin", "next");

// Cafe 739 in fixtures/dataset.json.
const CAFE_739_NAME = "FELIX ROASTING CO.";
// The h1 of app/page.tsx (task 452: visually hidden).
const HOME_HEADING = "Find a cafe to work from";

/**
 * The pages fetched, each with the status it must end at and the texts it
 * must contain (matched ignoring case, after HTML comments are removed).
 */
const RULES = [
  // Task 452: the home map and list, empty, with a search and by an old link.
  { path: "/", status: 200, texts: [HOME_HEADING], endsAt: "/" },
  // Task 455: a wish filters; no cafe of the fixture matches this search.
  {
    path: "/?q=quiet+cafe+with+outlets+in+Williamsburg",
    status: 200,
    texts: ["No cafes match"],
  },
  { path: "/?with=wifi", status: 200, texts: ["Devocion"] },
  { path: "/?view=map&page=2", status: 200, texts: [HOME_HEADING] },
  { path: "/cafes", status: 200, texts: ["cafes"] },
  // Task 461: a cafe's sheet over the map ("Directions" is on no older page).
  {
    path: "/cafes/739",
    status: 200,
    texts: [CAFE_739_NAME, "Directions", "Reports vary on outlets"],
  },
  // The HTML body is empty here; the heading of app/not-found.tsx is only in
  // the script data, so it is matched as raw text. Next sends the not-found
  // page with every route, so that heading is in every page's script data: the
  // text only counts together with the 404 status.
  {
    path: "/cafes/999999",
    status: 404,
    texts: ["Nothing at this address"],
  },
  // Task 307: the owner's evidence page.
  {
    path: "/admin/cafes/739",
    status: 200,
    texts: [CAFE_739_NAME, "outlets"],
  },
  {
    path: "/admin/cafes/999999",
    status: 404,
    texts: ["Nothing at this address"],
  },
  {
    path: "/conflicts",
    status: 200,
    texts: [
      "attribute disagreement",
      "identity doubt",
      "newer contradicts older",
    ],
  },
  { path: "/explore", status: 200, texts: [] },
  // Task 410: the owner's samples of the design system.
  { path: "/admin/design", status: 200, texts: ["Design samples"] },
  {
    path: "/explore?rowSet=mentions&groupBy=attribute&bar=wifi",
    status: 200,
    texts: ["wifi:"],
  },
  // Task 174: the local map, and a cafe that is not work-friendly opened in
  // the show-all view (its panel must show, not "Cafe not found").
  { path: "/map", status: 200, texts: ["work-friendly cafes", "show all"] },
  {
    path: "/map?show=all&cafe=739",
    status: 200,
    texts: [CAFE_739_NAME, "close"],
  },
];

export const PAGES = RULES.map((rule) => ({ path: rule.path }));

/**
 * The problems with one fetched page; [] means it passed.
 * @param {string} pagePath the path as listed in PAGES
 * @param {{ status: number, url: string, body: string }} response
 *   `url` is where the fetch ended after redirects; `body` is the HTML.
 * @returns {string[]}
 */
export function checkPage(pagePath, response) {
  const rule = RULES.find((item) => item.path === pagePath);
  if (rule === undefined) return [`no rule for ${pagePath}`];
  const problems = [];
  if (response.status !== rule.status) {
    problems.push(`status ${response.status}, expected ${rule.status}`);
  }
  if (rule.endsAt !== undefined) {
    let ended = "";
    try {
      ended = new URL(response.url).pathname;
    } catch {
      ended = response.url;
    }
    if (ended !== rule.endsAt) {
      problems.push(`ended at ${response.url}, expected ${rule.endsAt}`);
    }
  }
  // React separates adjacent text with `<!-- -->`; drop comments so a text
  // split by one still matches.
  const text = response.body.replace(/<!--[\s\S]*?-->/g, "").toLowerCase();
  for (const expected of rule.texts) {
    if (!text.includes(expected.toLowerCase())) {
      problems.push(`does not contain "${expected}"`);
    }
  }
  return problems;
}

/** The environment for build and server: fixture only, no Supabase values. */
function fixtureEnv() {
  const env = { ...process.env };
  for (const name of [
    "CAFE_DATA_SOURCE",
    "SUPABASE_URL",
    "SUPABASE_SERVER_KEY",
  ])
    Reflect.deleteProperty(env, name);
  return { ...env, CAFE_DATA_SOURCE: "fixture", NODE_ENV: "production" };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address !== null && typeof address === "object") {
          resolve(address.port);
        } else reject(new Error("could not get a free port"));
      });
    });
  });
}

function runBuild(env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [NEXT_BIN, "build"], {
      cwd: WEB,
      env,
      stdio: ["ignore", "inherit", "inherit"],
    });
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`next build exited ${code}`)),
    );
  });
}

function startServer(env, port) {
  // Its own process group, so stopping it stops anything it started too.
  const child = spawn(
    process.execPath,
    [NEXT_BIN, "start", "--port", String(port), "--hostname", "127.0.0.1"],
    { cwd: WEB, env, stdio: ["ignore", "inherit", "inherit"], detached: true },
  );
  const exited = new Promise((resolve) => child.once("exit", resolve));
  return { child, exited };
}

async function stopServer(server) {
  const { child, exited } = server;
  if (child.exitCode !== null || child.signalCode !== null) return;
  const signal = (name) => {
    try {
      process.kill(-child.pid, name);
    } catch {
      // Already gone.
    }
  };
  signal("SIGTERM");
  const timeout = new Promise((resolve) => setTimeout(resolve, 5000, "late"));
  if ((await Promise.race([exited, timeout])) === "late") {
    signal("SIGKILL");
    await exited;
  }
}

async function waitUntilUp(origin, server) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.child.exitCode !== null) {
      throw new Error(`next start exited ${server.child.exitCode}`);
    }
    try {
      await fetch(`${origin}/cafes`, { redirect: "manual" });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw new Error(`server at ${origin} did not answer within 60 seconds`);
}

async function main() {
  const env = fixtureEnv();
  await runBuild(env);
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  console.log(`smoke: starting next start at ${origin}`);
  const server = startServer(env, port);
  let failures = 0;
  try {
    await waitUntilUp(origin, server);
    for (const { path: pagePath } of PAGES) {
      const response = await fetch(`${origin}${pagePath}`);
      const problems = checkPage(pagePath, {
        status: response.status,
        url: response.url,
        body: await response.text(),
      });
      failures += problems.length;
      console.log(
        problems.length === 0
          ? `smoke: ok   ${pagePath}`
          : `smoke: FAIL ${pagePath}: ${problems.join("; ")}`,
      );
    }
  } finally {
    await stopServer(server);
    console.log(`smoke: stopped the server on 127.0.0.1:${port}`);
  }
  if (failures > 0) throw new Error(`${failures} problem(s) found`);
  console.log(`smoke: all ${PAGES.length} pages passed`);
}

const invoked = process.argv[1];
if (invoked !== undefined && import.meta.url === pathToFileURL(invoked).href) {
  main().catch((error) => {
    console.error(`smoke: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  });
}
