// Task 461: the public pages as Next opens them, `/` and `/cafes/<id>`, and the
// way from one to the other. Test-only.
//
// As in Next, a layout that two pages share is rendered once and stays: going
// to the other page changes the address and the page inside it, nothing else.
// Where the pages share none, the whole tree is replaced. Which files make a
// page is looked up (`routes.ts`), so the name of the route group is free.
//
// A press is only written down by `home-navigation.tsx`; `follow()` lets the
// page arrive.
import path from "node:path";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import {
  createContext,
  createElement,
  Fragment,
  isValidElement,
  use,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToString } from "react-dom/server";
import { expect } from "vitest";
import { ask, propsFor, type Answer, type SearchParams } from "./cafe-page";
import { arrivedAt, travelArrived, visits } from "./home-navigation";
import { routeAt } from "./routes";
import { installMatchMedia } from "./search-map";

type Render = (props: object) => ReactElement | Promise<ReactElement>;

const load = async (file: string): Promise<Render> =>
  ((await import(/* @vite-ignore */ file)) as { default: Render }).default;

const pathOf = (address: string): string =>
  new URL(address, "http://home.test").pathname;

function searchOf(address: string): SearchParams {
  const { searchParams } = new URL(address, "http://home.test");
  return Object.fromEntries(
    [...new Set(searchParams.keys())].map((name) => {
      const all = searchParams.getAll(name);
      return [name, all.length === 1 ? all[0] : all];
    }),
  );
}

interface Opened {
  kind: Answer["kind"];
  element: ReactElement;
  /** The layouts to put around it, outermost first. */
  layouts: string[];
}

/** What the server answers for an address, without the layouts. */
async function opened(address: string): Promise<Opened> {
  // The page asks for the width, which jsdom cannot tell.
  if (typeof window !== "undefined" && window.matchMedia === undefined) {
    installMatchMedia(390);
  }
  const route = routeAt(pathOf(address));
  const [folder, id] = pathOf(address).split("/").filter(Boolean);
  const answer: Answer =
    folder === undefined
      ? {
          kind: "page",
          element: await (
            await load(route.page)
          )({
            ...propsFor("", searchOf(address)),
            params: Promise.resolve({}),
          }),
        }
      : await ask(folder, decodeURIComponent(id!), searchOf(address));
  if (answer.kind === "page") return { ...answer, layouts: route.layouts };
  if (answer.kind === "redirect") throw new Error(`${address} redirects`);
  // Next draws the nearest not-found page inside the layouts of its folder.
  const holder = path.dirname(route.notFound);
  return {
    kind: "not found",
    element: createElement((await load(route.notFound)) as () => ReactElement),
    layouts: route.layouts.filter((file) =>
      holder.startsWith(path.dirname(file)),
    ),
  };
}

/** The layouts of an address, each asked once, around `children`. */
async function around(
  layouts: readonly string[],
  address: string,
  children: ReactElement,
): Promise<ReactElement> {
  let inside = children;
  for (const file of [...layouts].reverse()) {
    // A layout is given no search parameters.
    inside = await (
      await load(file)
    )({
      children: inside,
      params: Promise.resolve(routeAt(pathOf(address)).params),
    });
  }
  return inside;
}

/** The page of an address in its layouts, as one element. */
export async function pageElement(address: string): Promise<ReactElement> {
  const { element, layouts } = await opened(address);
  return await around(layouts, address, element);
}

/** Every value in the props of a page's elements: what may reach the browser. */
export function propsIn(node: unknown): string {
  if (node === null || typeof node !== "object") return String(node ?? "");
  if (isValidElement<object>(node)) return propsIn(node.props);
  return Object.values(node).map(propsIn).join("\n");
}

const Page = createContext<ReactNode>(null);
const Outlet = () => use(Page);

/** The server's HTML of an address, in an element outside the document. */
export async function servedHtml(address: string): Promise<string> {
  const element = await pageElement(address);
  arrivedAt(address);
  // Not `vi.stubGlobal`: undoing that would undo the test's own screen.
  const browser = Object.getOwnPropertyDescriptor(globalThis, "window")!;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: undefined,
  });
  try {
    return renderToString(element);
  } finally {
    Object.defineProperty(globalThis, "window", browser);
  }
}

export interface OpenApp {
  root: HTMLElement;
  /** Lets the page that a press, Back or Forward asked for arrive. */
  follow: () => Promise<void>;
  /** Goes to an address, as a link anywhere on the page would. */
  goTo: (address: string) => Promise<void>;
  /** The browser's Back, and the page it leads to. */
  back: () => Promise<void>;
  /** Task 462: the browser's Forward, and the page it leads to. */
  forward: () => Promise<void>;
}

/** Opens an address directly, in an empty document. */
export async function openApp(address: string): Promise<OpenApp> {
  cleanup();
  let shown = pathOf(address);
  let seen = 0;
  let chain: string | null = null;
  let frame: ReactElement = <Outlet />;

  async function draw(to: string): Promise<ReactElement> {
    const { element, layouts } = await opened(to);
    const wanted = layouts.join("\n");
    if (chain !== wanted) {
      frame = (
        <Fragment key={wanted}>
          {await around(layouts, to, <Outlet />)}
        </Fragment>
      );
      chain = wanted;
    }
    return (
      <Page value={<Fragment key={pathOf(to)}>{element}</Fragment>}>
        {frame}
      </Page>
    );
  }

  const first = await draw(address);
  arrivedAt(address);
  seen = visits.length;
  const view = render(first);

  async function arrive(to: string, history?: "push" | "replace") {
    const next = await draw(to);
    shown = pathOf(to);
    await act(async () => {
      if (history !== undefined) arrivedAt(to, history);
      else travelArrived();
      view.rerender(next);
    });
  }

  async function follow(): Promise<void> {
    const asked = visits.slice(seen).at(-1);
    seen = visits.length;
    if (asked !== undefined) return await arrive(asked.href, asked.history);
    // Back or Forward: the address changes first.
    await waitFor(() => expect(window.location.pathname).not.toBe(shown));
    await arrive(window.location.pathname + window.location.search);
  }

  return {
    root: view.container,
    follow,
    goTo: (to) => arrive(to, "push"),
    back: async () => {
      act(() => window.history.back());
      await follow();
    },
    forward: async () => {
      act(() => window.history.forward());
      await follow();
    },
  };
}
