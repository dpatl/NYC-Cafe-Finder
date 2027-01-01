// Task 332: a stand-in for Next's navigation in the tests that render the home
// page. Test-only. Nothing is loaded: a navigation is written down in
// `visits`, and the test decides when the new page arrives, as a slow phone
// connection would.
//
// `fakeNavigation` replaces parts of "next/navigation", `fakeLink` all of
// "next/link". Both write to the same list, so it does not matter whether a
// press goes through the link itself or through the router: each of them asks
// the server for the page.
//
// Task 455: the address is that of the document. As in Next 16.5.1
// (`client/components/app-router.js`), `history.pushState` and `replaceState`
// change what `useSearchParams` gives without asking the server, unless the
// state handed to them is Next's own (`__NA`, as in `history.state`), and Back
// and Forward give the address of the entry they come to.
//
// Task 461: the path, its id and its segments follow the address too, and
// `router.back()` is the browser's Back.
//
// Next gives the address that Back leads to in a transition, so the page draws
// once more at the old address after `popstate`. A test that needs that asks
// for `travelLate()`; `travelArrived()` then gives the address.
//
// Task 462: as Next's link, the fake one leaves a press with Ctrl, Cmd, Shift or
// Alt to the browser, which opens the address elsewhere.
import {
  createContext,
  use,
  useMemo,
  useSyncExternalStore,
  type ComponentProps,
  type MouseEvent,
} from "react";

export interface Visit {
  href: string;
  history: "push" | "replace";
  scroll: boolean;
  via: "link" | "router";
}

interface Store {
  visits: Visit[];
  /** Path and query, as the router has them. */
  address: string;
  loading: string | null;
  /** Back and Forward give their address only at `travelArrived`. */
  late: boolean;
  listeners: Set<() => void>;
}

// On the global object: `vi.resetModules()` can make a second copy of this
// module, and there is one address bar.
const kept = globalThis as { homeNavigation?: Store };
const isNew = kept.homeNavigation === undefined;
const store: Store = (kept.homeNavigation ??= {
  visits: [],
  address: "/",
  loading: null,
  late: false,
  listeners: new Set(),
});

/** Every navigation asked for since `resetNavigation`. */
export const visits: Visit[] = store.visits;

const tell = () => store.listeners.forEach((listener) => listener());

function subscribe(listener: () => void): () => void {
  store.listeners.add(listener);
  return () => void store.listeners.delete(listener);
}

function visit(entry: Visit): void {
  visits.push(entry);
  store.loading = entry.href;
  tell();
}

const addressBar = () => window.location.pathname + window.location.search;

type Write = "pushState" | "replaceState";

/** What Next's router itself does: past its own patch, and past any spy. */
function write(how: Write, href: string): void {
  if (typeof window === "undefined") return;
  History.prototype[how].call(window.history, { __NA: true }, "", href);
}

if (isNew && typeof window !== "undefined") {
  for (const how of ["pushState", "replaceState"] as const) {
    window.history[how] = (data: unknown, unused, url) => {
      const given = data as { __NA?: boolean } | null | undefined;
      const next = given?.__NA ? data : { ...(given ?? {}), __NA: true };
      History.prototype[how].call(window.history, next, unused, url);
      if (given?.__NA) return;
      store.address = addressBar();
      tell();
    };
  }
  window.addEventListener("popstate", () => {
    if (!store.late) travelArrived();
  });
}

/** From here to `resetNavigation`, Back and Forward are as late as Next's. */
export function travelLate(): void {
  store.late = true;
}

/** The page that Back or Forward leads to is there. */
export function travelArrived(): void {
  store.address = addressBar();
  tell();
}

/** The page at `href` is there: nothing is loading any more. */
export function arrivedAt(
  href: string,
  history: Visit["history"] = "replace",
): void {
  write(history === "push" ? "pushState" : "replaceState", href);
  store.address = href;
  store.loading = null;
  tell();
}

export function resetNavigation(href = "/"): void {
  visits.length = 0;
  store.late = false;
  arrivedAt(href);
}

const go =
  (history: Visit["history"]) =>
  (href: string, options?: { scroll?: boolean }): void =>
    visit({ href, history, scroll: options?.scroll ?? true, via: "router" });

const router = {
  push: go("push"),
  replace: go("replace"),
  refresh: () => undefined,
  prefetch: () => undefined,
  back: () => window.history.back(),
  forward: () => window.history.forward(),
};

function useAddress(): string {
  const now = () => store.address;
  return useSyncExternalStore(subscribe, now, now);
}

function useQuery(): URLSearchParams {
  const address = useAddress();
  return useMemo(
    () => new URL(address, "http://home.test").searchParams,
    [address],
  );
}

function usePath(): string {
  return new URL(useAddress(), "http://home.test").pathname;
}

/** As in the layout that `/` and `/cafes/<id>` share (task 461). */
function useSegments(): string[] {
  return usePath().split("/").filter(Boolean);
}

export const fakeNavigation = {
  useRouter: () => router,
  usePathname: usePath,
  useSearchParams: useQuery,
  useParams: (): Record<string, string> => {
    const [first, id] = useSegments();
    return first === "cafes" && id !== undefined ? { id } : {};
  },
  useSelectedLayoutSegments: useSegments,
  useSelectedLayoutSegment: () => useSegments()[0] ?? null,
};

const LinkHref = createContext<string | null>(null);

type FakeLinkProps = Omit<ComponentProps<"a">, "href"> & {
  href: string;
  replace?: boolean;
  scroll?: boolean;
  prefetch?: boolean | "auto" | null;
  onNavigate?: (event: { preventDefault: () => void }) => void;
};

function FakeLink({
  href,
  replace = false,
  scroll = true,
  prefetch,
  onNavigate,
  onClick,
  children,
  ...rest
}: FakeLinkProps) {
  // Not an attribute of a link, and nothing is loaded here.
  void prefetch;
  function press(event: MouseEvent<HTMLAnchorElement>): void {
    onClick?.(event);
    if (event.defaultPrevented) return;
    const { metaKey, ctrlKey, shiftKey, altKey } = event;
    if (metaKey || ctrlKey || shiftKey || altKey) return;
    event.preventDefault();
    let stopped = false;
    onNavigate?.({ preventDefault: () => (stopped = true) });
    if (stopped) return;
    const history = replace ? "replace" : "push";
    visit({ href, history, scroll, via: "link" });
  }
  return (
    <a {...rest} href={href} onClick={press}>
      <LinkHref value={href}>{children}</LinkHref>
    </a>
  );
}

function useLinkStatus(): { pending: boolean } {
  const href = use(LinkHref);
  const now = useSyncExternalStore(
    subscribe,
    () => store.loading,
    () => null,
  );
  return { pending: href !== null && now === href };
}

export const fakeLink = { default: FakeLink, useLinkStatus };
