// @vitest-environment jsdom
//
// Task 336, criteria 2 to 7: the shell, the wording and the data problem that
// visitors meet, and the owner's pages left as they were. The built app is in
// `smoke.test.ts`; criterion 8 needs a real browser.
//
// Amended by task 452: "/" is a map that fills the window, so it has no header,
// footer or page frame, also when the data fails.
//
// Pages are opened in the real root layout. `usePathname` and the data source
// are replaced; the rows are the committed fixture's.
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";
import {
  createElement,
  isValidElement,
  useSyncExternalStore,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataSourceError } from "@/lib/data/source";
import type { Dataset } from "@/lib/data/types";
import { ODD_LIVE_CAFES } from "./helpers/cafe-page";
import { arrivedAt } from "./helpers/home-navigation";
import { homeElement, textOf } from "./helpers/home-page";
import { pageElement } from "./helpers/map-app";
import { readWeb } from "./helpers/repo";
import { deepFreeze, loadFixture } from "./helpers/rows";
import { minHeightOf } from "./helpers/search-items";
import { installMatchMedia } from "./helpers/search-map";
import {
  logged,
  ownerWordsIn,
  PLAIN_PROBLEM,
  visibleText,
} from "./helpers/visitor-words";

const state = vi.hoisted(() => ({
  path: "/" as string | null,
  listeners: new Set<() => void>(),
  load: (): Promise<unknown> => Promise.reject(new Error("not set")),
}));

function goTo(path: string | null): void {
  state.path = path;
  // The page's own parts read the same address.
  if (path !== null) arrivedAt(path);
  state.listeners.forEach((listener) => listener());
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDataset: () => state.load(),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import("./helpers/home-navigation")).fakeNavigation,
  usePathname: () =>
    useSyncExternalStore(
      (listener) => {
        state.listeners.add(listener);
        return () => void state.listeners.delete(listener);
      },
      () => state.path,
      () => state.path,
    ),
}));
// A press changes the path and loads nothing, as a soft navigation does.
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({
    href,
    prefetch,
    scroll,
    replace,
    onNavigate,
    ...rest
  }: ComponentProps<"a"> & Record<string, unknown>) => {
    void [prefetch, scroll, replace, onNavigate];
    return createElement("a", {
      ...rest,
      href,
      onClick: (event: { preventDefault: () => void }) => {
        event.preventDefault();
        goTo(String(href));
      },
    });
  },
}));
vi.mock("@/components/map/map-view", () => ({
  LazyPublicMap: () => createElement("div"),
}));

const fixture: Dataset = deepFreeze(loadFixture());
const NAV = ["/cafes", "/conflicts", "/explore", "/map"];
// Task 461: a cafe's page has no shell any more, as "/".
const PUBLIC_PATHS = [
  "/cafes/739/extra",
  "/nothing-here",
  "/mapping",
  "/_not-found",
  null,
];
/** Each owner page of criterion 4 and the link that is marked on it. */
const OWNER_PAGES = [
  ["/cafes", "/cafes"],
  ["/admin/cafes/739", "/cafes"],
  ["/conflicts", "/conflicts"],
  ["/explore", "/explore"],
  ["/map", "/map"],
] as const;

async function layoutOf(children: ReactNode): Promise<ReactElement> {
  const layout = (await import("@/app/layout")).default as unknown as (props: {
    children: ReactNode;
  }) => Promise<ReactElement>;
  return await layout({ children });
}

/** The body of the server's HTML for a page at this path. */
async function serve(
  path: string | null,
  children: ReactNode = "page",
): Promise<HTMLElement> {
  state.path = path;
  if (path !== null) arrivedAt(path);
  const markup = renderToStaticMarkup(await layoutOf(children));
  document.body.innerHTML = new DOMParser().parseFromString(
    markup,
    "text/html",
  ).body.innerHTML;
  return document.body;
}

async function notFoundPage(): Promise<ReactElement> {
  return createElement((await import("@/app/not-found")).default);
}

/** What `/cafes/<id>` answers, in its layouts: its page, or not found. */
const cafePage = (id: string): Promise<ReactElement> =>
  pageElement(`/cafes/${id}`);

const banner = (body: HTMLElement) => within(body).getByRole("banner");
const footer = (body: HTMLElement) => within(body).getByRole("contentinfo");
const linksIn = (root: HTMLElement) => within(root).queryAllByRole("link");
const linkList = (root: HTMLElement) =>
  linksIn(root).map((link) => [textOf(link), link.getAttribute("href")]);
const currentIn = (body: HTMLElement) =>
  linksIn(banner(body))
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.getAttribute("href"));

function expectPublicShell(body: HTMLElement): void {
  expect(linkList(banner(body))).toEqual([["NYC Cafe Finder", "/"]]);
  expect(textOf(banner(body))).toBe("NYC Cafe Finder");
  expect(within(banner(body)).queryAllByRole("navigation")).toEqual([]);
  expect(linkList(footer(body))).toEqual([["Owner", "/cafes"]]);
  expect(footer(body).querySelector("time")).toBeNull();
  expect(ownerWordsIn(visibleText(banner(body)))).toEqual([]);
  expect(ownerWordsIn(visibleText(footer(body)))).toEqual([]);
}

/** Task 452: the page of a map alone, with nothing of the site around it. */
function expectNoShell(body: HTMLElement): void {
  const mains = within(body).getAllByRole("main");
  expect(mains).toHaveLength(1);
  expect(body.querySelectorAll("footer, nav")).toHaveLength(0);
  // A bar inside the page may be a <header>; the site's stands outside it.
  const outside = [...body.querySelectorAll("header")].filter(
    (each) => !mains[0]!.contains(each),
  );
  expect(outside).toEqual([]);
  expect(textOf(body)).not.toContain("NYC Cafe Finder");
  expect(textOf(body)).not.toContain("Cafes to work from in New York");
  expect(body.querySelector("time")).toBeNull();
  const frame = [...mains[0]!.classList].filter((name) =>
    /(?:^|:)(?:max-w-|p[xytrbl]?-(?!0$))/.test(name),
  );
  expect(frame, "no page padding or width").toEqual([]);
}

function expectOwnerShell(body: HTMLElement, marked: string): void {
  expect(linkList(banner(body))).toEqual([
    ["NYC Cafe Finder", "/"],
    ["Cafes", "/cafes"],
    ["Conflicts", "/conflicts"],
    ["Explore", "/explore"],
    ["Map", "/map"],
  ]);
  expect(currentIn(body)).toEqual([marked]);
  const times = footer(body).querySelectorAll("time");
  expect(times).toHaveLength(1);
  expect(times[0]!.getAttribute("datetime")).toBe(fixture.meta.generated_at);
  expect(textOf(footer(body))).toMatch(
    /fixture loaded \d{4}-\d\d-\d\d \d\d:\d\d UTC/,
  );
}

beforeEach(() => {
  state.load = () => Promise.resolve(fixture);
  installMatchMedia(390);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("criterion 2: the header and footer of a public page", () => {
  it.each(PUBLIC_PATHS)(
    "at %s: the name in the header, one Owner link in the footer",
    async (path) => {
      expectPublicShell(await serve(path));
    },
  );

  it("the footer has the product name and one line in visitor words", async () => {
    const foot = footer(await serve("/nothing-here"));
    const lines = [...foot.querySelectorAll("p")].map(textOf);
    expect(lines).toContain("NYC Cafe Finder");
    const others = lines.filter(
      (line) => line !== "NYC Cafe Finder" && line !== "Owner",
    );
    expect(others).toHaveLength(1);
    expect(others[0]).toMatch(/cafes?\b.*New York|New York.*cafes?\b/i);
  });

  it.each(["supabase", "failed"])(
    "source %s: no label, no load time, no word that it failed",
    async (mode) => {
      state.load = () =>
        mode === "failed"
          ? Promise.reject(new DataSourceError("a private detail"))
          : Promise.resolve({ meta: { ...fixture.meta, origin: "supabase" } });
      const body = await serve("/nothing-here");
      expectPublicShell(body);
      expect(textOf(footer(body))).not.toMatch(/\blive\b|\bloaded\b/i);
      expect(body.innerHTML).not.toContain("a private detail");
    },
  );

  it("the name, the Owner link and the not-found link are 44px high, with the focus ring", async () => {
    const body = await serve("/nothing-here", await notFoundPage());
    const links = linksIn(body);
    expect(links.map(textOf)).toEqual([
      "NYC Cafe Finder",
      "Back to the search",
      "Owner",
    ]);
    for (const link of links) {
      expect(await minHeightOf(link), textOf(link)).toBeGreaterThanOrEqual(44);
      expect([...link.classList], textOf(link)).toEqual(
        expect.arrayContaining([
          "focus-visible:ring-2",
          "focus-visible:ring-ring",
        ]),
      );
    }
  });
});

describe("task 452, criterion 1: the home page has no shell", () => {
  it.each([
    {},
    { q: "devocion" },
    { q: "Astoria" },
    { view: "map", page: "2" },
  ])("with %j: the page alone, its h1 in main", async (params) => {
    const body = await serve("/", await homeElement(params));
    expectNoShell(body);
    const main = within(body).getByRole("main");
    const headings = within(body).getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(main.contains(headings[0]!)).toBe(true);
    expect(main.querySelector('input[name="q"]')).not.toBeNull();
    expect(linkList(body).filter(([, href]) => href === "/cafes")).toEqual([
      ["Owner", "/cafes"],
    ]);
  });

  it.each(["supabase", "failed"])(
    "source %s: no shell either",
    async (mode) => {
      state.load = () =>
        mode === "failed"
          ? Promise.reject(new DataSourceError("a private detail"))
          : Promise.resolve({ meta: { ...fixture.meta, origin: "supabase" } });
      const body = await serve("/");
      expectNoShell(body);
      expect(body.innerHTML).not.toContain("a private detail");
    },
  );
});

describe("task 461: an open cafe has no shell either", () => {
  it.each(["739", "2210", "163"])("/cafes/%s: the page alone", async (id) => {
    const body = await serve(`/cafes/${id}`, await cafePage(id));
    expectNoShell(body);
    const headings = within(body).getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(within(body).getByRole("main").contains(headings[0]!)).toBe(true);
  });

  /** The elements around the not-found page that give it room at the sides. */
  function sidePadding(body: HTMLElement): number {
    let count = 0;
    let at = within(body).getByRole("heading", { level: 1 }).parentElement;
    for (; at !== null; at = at.parentElement) {
      if ([...at.classList].some((name) => /^p[xl]?-(?!0$)/.test(name))) {
        count += 1;
      }
    }
    return count;
  }

  it.each(["999999", "abc"])(
    "not found at /cafes/%s: with the normal page padding and a link home",
    async (id) => {
      const body = await serve(`/cafes/${id}`, await cafePage(id));
      expect(textOf(within(body).getByRole("heading", { level: 1 }))).toBe(
        "Nothing at this address",
      );
      expect(sidePadding(body)).toBe(1);
      expect(linkList(within(body).getByRole("main"))).toEqual([
        ["Back to the search", "/"],
      ]);
    },
  );

  it("not found elsewhere has that padding once, as before", async () => {
    expect(
      sidePadding(await serve("/nothing-here", await notFoundPage())),
    ).toBe(1);
  });

  it("the owner's list at /cafes keeps its header", async () => {
    const page = (await import("@/app/cafes/page")).default as unknown as (
      props: object,
    ) => Promise<ReactElement>;
    const body = await serve(
      "/cafes",
      await page({ searchParams: Promise.resolve({}) }),
    );
    expectOwnerShell(body, "/cafes");
    expect(body.querySelector('[data-slot="sheet"]')).toBeNull();
  });
});

describe("criterion 3: no owner words on public pages", () => {
  it.each([
    {},
    { q: "wifi" },
    { q: "wifi", view: "map" },
    { q: "wifi", page: "2" },
    { q: "quiet cafe with outlets in Williamsburg" },
    { q: "open now near me not loud" },
    { q: "zzzz" },
    { q: "café ☕ 咖啡 \u200b" },
    { q: "   " },
  ])("the home page with %j", async (params) => {
    const body = await serve("/", await homeElement(params));
    const text = visibleText(body);
    expect(text).toContain("Find a cafe to work from");
    expect(ownerWordsIn(text)).toEqual([]);
  });

  it.each(["/cafes/999999", "/nothing-here"])(
    "not found at %s",
    async (path) => {
      const body = await serve(
        path,
        path === "/nothing-here"
          ? await notFoundPage()
          : await cafePage("999999"),
      );
      const text = visibleText(body);
      expect(text).toContain("Nothing at this address");
      expect(ownerWordsIn(text)).toEqual([]);
    },
  );

  it("sweep: every fixture cafe and the odd live ones", async () => {
    const cafes = [
      ...fixture.cafes.filter(({ match_exclude }) => match_exclude === null),
      ...ODD_LIVE_CAFES,
    ];
    expect(cafes.length).toBeGreaterThan(50);
    const ids = new Set(ODD_LIVE_CAFES.map(({ id }) => id));
    const all = {
      ...fixture,
      cafes: [
        ...fixture.cafes.filter(({ id }) => !ids.has(id)),
        ...ODD_LIVE_CAFES,
      ],
    };
    state.load = () => Promise.resolve(all);
    const found: string[] = [];
    for (const { id } of cafes) {
      const body = await serve(`/cafes/${id}`, await cafePage(String(id)));
      expect(within(body).getAllByRole("heading", { level: 1 })).toHaveLength(
        1,
      );
      found.push(...ownerWordsIn(visibleText(body)).map((w) => `${id}: ${w}`));
    }
    expect(found).toEqual([]);
  });

  it("the default description is in visitor words", async () => {
    const { metadata } = await import("@/app/layout");
    expect(metadata.description).toMatch(/cafe/i);
    expect(ownerWordsIn(String(metadata.description))).toEqual([]);
  });

  it("the check itself finds the words, whatever the case or spacing", () => {
    expect(
      ownerWordsIn("The Viewer;  DATA NOT\n loaded in .ENV.local"),
    ).toEqual(["viewer", ".env", "data not loaded"]);
    expect(ownerWordsIn("Cafes to work from in New York")).toEqual([]);
  });
});

describe("criterion 4: the owner's shell is as before", () => {
  it.each(OWNER_PAGES)("at %s with %s marked", async (path, marked) => {
    expectOwnerShell(await serve(path), marked);
  });

  it.each(["/admin", "/admin/nothing"])(
    "%s has the owner's links, none marked",
    async (path) => {
      const body = await serve(path);
      expect(linkList(banner(body)).map(([, href]) => href)).toEqual([
        "/",
        ...NAV,
      ]);
      expect(currentIn(body)).toEqual([]);
    },
  );

  it.each(OWNER_PAGES)(
    "at %s a failed source still reads: data not loaded",
    async (path) => {
      state.load = () => Promise.reject(new DataSourceError("x"));
      expect(textOf(footer(await serve(path)))).toContain("data not loaded");
    },
  );
});

describe("criterion 5: a data source problem on a public page", () => {
  const DETAILS = [
    'CAFE_DATA_SOURCE is "bogus", which is not a known source. Use "fixture".',
    "SUPABASE_SERVER_KEY is not set. Fill it in in web/.env.local.",
    "The database answered with no cafes: check row-level security.",
    'Bad value <img src=x onerror="alert(1)"> & é ☕\nsecond line',
  ];
  const pages: [string, () => Promise<ReactElement>][] = [
    ["/", () => homeElement({})],
    ["/?q=wifi", () => homeElement({ q: "wifi" })],
    ["/cafes/739", () => cafePage("739")],
    ["/cafes/999999", () => cafePage("999999")],
  ];

  const watchConsole = () => {
    const spies = (["error", "warn", "info", "log"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
    return () => logged(spies.flatMap((spy) => spy.mock.calls));
  };

  it.each(
    pages.flatMap(([address, open]) =>
      DETAILS.map((detail) => ({ address, open, detail })),
    ),
  )(
    "$address shows the plain message and logs: $detail",
    async ({ address, open, detail }) => {
      const log = watchConsole();
      state.load = () => Promise.reject(new DataSourceError(detail));
      const body = await serve(address.split("?")[0]!, await open());
      expectNoShell(body);
      const main = within(body).getByRole("main");
      expect(textOf(within(main).getByRole("alert"))).toContain(PLAIN_PROBLEM);
      expect(within(body).getAllByRole("heading", { level: 1 })).toHaveLength(
        1,
      );
      expect(ownerWordsIn(visibleText(body))).toEqual([]);
      for (const secret of ["bogus", "SUPABASE", "row-level", "onerror"]) {
        expect(body.innerHTML).not.toContain(secret);
      }
      expect(log()).toContain(detail);
    },
  );

  it.each(["", "   "])(
    "a problem with the message %j shows no setting name either",
    async (detail) => {
      watchConsole();
      state.load = () => Promise.reject(new DataSourceError(detail));
      const body = await serve("/", await homeElement({}));
      expect(textOf(body)).toContain(PLAIN_PROBLEM);
      expect(ownerWordsIn(visibleText(body))).toEqual([]);
    },
  );

  it("a page that works logs nothing", async () => {
    const log = watchConsole();
    await serve("/", await homeElement({}));
    await serve("/cafes/739", await cafePage("739"));
    expect(log()).toBe("");
  });

  it("/cafes still shows the detail of the setting", async () => {
    watchConsole();
    state.load = () => Promise.reject(new DataSourceError(DETAILS[0]!));
    const page = (await import("@/app/cafes/page")).default as unknown as (
      props: object,
    ) => Promise<ReactElement>;
    const body = await serve(
      "/cafes",
      await page({ searchParams: Promise.resolve({}) }),
    );
    const alert = within(body).getByRole("alert");
    expect(textOf(alert)).toContain(DETAILS[0]);
    expect(textOf(alert)).not.toContain(PLAIN_PROBLEM);
  });
});

describe("criterion 7: the shell follows the path without a reload", () => {
  /** The parts of <body>, as the layout gave them for one request. */
  async function openInBrowser(path: string): Promise<HTMLElement> {
    state.path = path;
    const find = (node: ReactNode): ReactNode => {
      if (Array.isArray(node)) return node.map(find).find(Boolean);
      if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
      return node.type === "body"
        ? node.props.children
        : find(node.props.children);
    };
    const inside = find(await layoutOf("page"));
    expect(inside, "the <body> of the layout").toBeTruthy();
    return render(<>{inside}</>).container;
  }

  it("a public page to /cafes through Owner, and to / through the name", async () => {
    const body = await openInBrowser("/nothing-here");
    expectPublicShell(body);
    const load = vi.fn(() => Promise.resolve(fixture));
    state.load = load;

    fireEvent.click(within(footer(body)).getByRole("link", { name: "Owner" }));
    expect(state.path).toBe("/cafes");
    expectOwnerShell(body, "/cafes");

    fireEvent.click(linksIn(banner(body))[0]!);
    expect(state.path).toBe("/");
    expectNoShell(body);

    // And back, as from the home's own Owner link or a row.
    act(() => goTo("/cafes"));
    expectOwnerShell(body, "/cafes");
    act(() => goTo("/cafes/739"));
    expectNoShell(body);
    // The layout was not asked for again.
    expect(load).not.toHaveBeenCalled();
  });

  it("a cafe page opened first, then each owner page, then not found", async () => {
    const body = await openInBrowser("/cafes/739");
    expectNoShell(body);
    for (const [path, marked] of OWNER_PAGES) {
      act(() => goTo(path));
      expectOwnerShell(body, marked);
    }
    act(() => goTo("/nothing-here"));
    expectPublicShell(body);
  });
});

describe("the documents describe the two shells", () => {
  it("DESIGN.md's shell rule names the Owner link", () => {
    const design = readWeb("DESIGN.md");
    const start = design.indexOf("- The app shell (");
    expect(start).toBeGreaterThan(-1);
    const bullet = design.slice(start).split(/\n(?:- |\n)/)[0]!;
    expect(bullet.replace(/\s+/g, " ")).toMatch(/\bOwner\b[^.]*\blink\b/);
  });

  it("README says that a visitor gets a plain message and the log the detail", () => {
    const readme = readWeb("README.md").replace(/\s+/g, " ");
    const start = readme.indexOf("A data source problem is shown by the page");
    expect(start).toBeGreaterThan(-1);
    expect(readme.slice(start, start + 1500)).toMatch(/\blog(?:s|ged)?\b/i);
  });
});
