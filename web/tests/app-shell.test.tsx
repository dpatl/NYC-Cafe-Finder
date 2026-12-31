// @vitest-environment jsdom
//
// Task 102, criterion 3: a component test renders the app shell and finds nav
// links with hrefs /cafes, /conflicts, /explore. Task 284: / is the search page.
// Task 336: the nav links are on the owner's pages only.
import { cleanup, render, within } from "@testing-library/react";
import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pageElement } from "./helpers/map-app";
import { installMatchMedia } from "./helpers/search-map";

// Task 106 made /cafes a server component that reads the data layer and takes
// `searchParams`, with client filter controls that use the router. So this
// file lets `server-only` load, gives the router hooks something to return,
// and passes each page an empty query string. The assertions are unchanged.
vi.mock("server-only", () => ({}));

const address = vi.hoisted(() => ({ path: "/cafes" }));

const navigation = vi.hoisted(() => {
  const router = {
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  };
  return {
    redirect: vi.fn((url: string): never => {
      throw new Error(`NEXT_REDIRECT:${url}`);
    }),
    permanentRedirect: vi.fn((url: string): never => {
      throw new Error(`NEXT_REDIRECT:${url}`);
    }),
    useRouter: () => router,
    usePathname: () => address.path,
    useSearchParams: () => new URLSearchParams(),
  };
});

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, ...navigation };
});

type Component<P> = (props: P) => ReactElement | Promise<ReactElement>;

/** Turns a sync or async (server) component into an element to render. */
async function toElement<P extends object>(
  component: Component<P>,
  props: P,
): Promise<ReactElement> {
  if (component.constructor.name === "AsyncFunction") {
    return await component(props);
  }
  return createElement(component as (props: P) => ReactElement, props);
}

/**
 * Renders the root layout. It owns <html> and <body>, so it is rendered to
 * markup and its body is placed in the test document.
 */
async function renderShell(children: ReactNode): Promise<HTMLElement> {
  const layout = (await import("../src/app/layout")).default as unknown;
  const element = await toElement(
    layout as Component<{ children: ReactNode }>,
    { children },
  );
  const parsed = new DOMParser().parseFromString(
    renderToStaticMarkup(element),
    "text/html",
  );
  document.body.innerHTML = parsed.body.innerHTML;
  return document.body;
}

const ROUTES = ["/cafes", "/conflicts", "/explore"] as const;

const PAGES = {
  "/cafes": () => import("../src/app/cafes/page"),
  "/conflicts": () => import("../src/app/conflicts/page"),
  "/explore": () => import("../src/app/explore/page"),
} satisfies Record<
  (typeof ROUTES)[number],
  () => Promise<{ default: unknown }>
>;

/** The props Next gives a page that was opened with no query string. */
function emptyQuery(): object {
  return { searchParams: Promise.resolve({}) };
}

// Task 110 made /explore a real page with a Recharts chart. Recharts measures
// its container with `ResizeObserver`, which jsdom does not have, so a stand-in
// is installed here. The assertions are unchanged: /explore still renders a
// heading of its own first.
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  address.path = "/cafes";
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  navigation.redirect.mockClear();
  navigation.permanentRedirect.mockClear();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("criterion 3: app shell renders with nav links", () => {
  it("shows the product name in the header", async () => {
    const body = await renderShell("page content");
    const header = within(body).getByRole("banner");
    expect(header.textContent).toMatch(/NYC\s+Cafe\s+Finder/i);
  });

  it.each(ROUTES)("has exactly one nav link with href %s", async (route) => {
    const body = await renderShell("page content");
    const nav = within(within(body).getByRole("banner")).getByRole(
      "navigation",
    );
    const matching = within(nav)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href") === route);
    expect(matching).toHaveLength(1);
    expect(matching[0]?.textContent?.trim()).not.toBe("");
  });

  it("gives the three nav links different labels", async () => {
    const body = await renderShell("page content");
    const nav = within(body).getByRole("navigation");
    const labels = within(nav)
      .getAllByRole("link")
      .filter((link) =>
        (ROUTES as readonly string[]).includes(link.getAttribute("href") ?? ""),
      )
      .map((link) => link.textContent?.trim().toLowerCase());
    expect(new Set(labels).size).toBe(ROUTES.length);
  });

  it("sweep: every link in the shell points at a route that exists", async () => {
    const body = await renderShell("page content");
    const hrefs = within(body)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(hrefs.length).toBeGreaterThanOrEqual(ROUTES.length);
    // Amended by task 174: the owner nav also links to the local /map.
    const allowed: readonly (string | null)[] = ["/", ...ROUTES, "/map"];
    expect(hrefs.filter((href) => !allowed.includes(href))).toEqual([]);
  });

  it("renders the page inside the shell and outside the header", async () => {
    const body = await renderShell(
      createElement("p", { "data-testid": "child" }, "Zażółć café ☕ content"),
    );
    const child = within(body).getByTestId("child");
    expect(child.textContent).toBe("Zażółć café ☕ content");
    expect(within(body).getByRole("banner").contains(child)).toBe(false);
  });

  // Amended by task 452: "/" has no shell; by task 461: nor has /cafes/739.
  it.each(["/cafes/739/extra", "/nope"])(
    "task 336: at %s the shell links only to / and, for the owner, /cafes",
    async (path) => {
      address.path = path;
      const body = await renderShell("page content");
      expect(
        within(body)
          .getAllByRole("link")
          .map((link) => link.getAttribute("href")),
      ).toEqual(["/", "/cafes"]);
      expect(within(body).queryAllByRole("navigation")).toEqual([]);
    },
  );

  it("renders with no page content at all", async () => {
    const body = await renderShell(null);
    expect(within(body).getByRole("banner")).toBeTruthy();
    expect(within(body).getAllByRole("link").length).toBeGreaterThanOrEqual(3);
  });
});

describe("criterion 3: pages behind the nav links", () => {
  it.each(ROUTES)("%s renders a heading", async (route) => {
    const page = (await PAGES[route]()).default as Component<object>;
    const view = render(await toElement(page, emptyQuery()));
    const headings = view.getAllByRole("heading");
    expect(headings.length).toBeGreaterThanOrEqual(1);
    expect(headings[0]?.textContent?.trim()).not.toBe("");
  });

  it("gives each placeholder page its own heading", async () => {
    const titles: string[] = [];
    for (const route of ROUTES) {
      const page = (await PAGES[route]()).default as Component<object>;
      const view = render(await toElement(page, emptyQuery()));
      titles.push(view.getAllByRole("heading")[0]?.textContent?.trim() ?? "");
      cleanup();
    }
    expect(new Set(titles).size).toBe(ROUTES.length);
  });
});

// Amended by task 284 (was "/ redirects to exactly /cafes"): "/" is the search
// page. tests/home-page.test.tsx covers what it shows.
describe("task 284: / is a page of its own", () => {
  it("does not redirect and has one h1", async () => {
    // Task 335: the page's map asks for the width, which jsdom cannot answer.
    installMatchMedia(390);
    // Task 461: with the layout it is in, where the page is now.
    address.path = "/";
    const home = async () => await pageElement("/");
    let view: ReturnType<typeof render> | undefined;
    let thrown: unknown;
    try {
      view = render(await toElement(home, emptyQuery()));
    } catch (error) {
      thrown = error;
    }
    expect(navigation.redirect.mock.calls).toEqual([]);
    expect(navigation.permanentRedirect.mock.calls).toEqual([]);
    expect(thrown).toBeUndefined();
    expect(view?.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });
});
