// Task 332: a stand-in for Next's navigation in the tests that render the home
// page. Test-only. Nothing is loaded: a navigation is written down in
// `visits`, and the test decides when the new page arrives, as a slow phone
// connection would.
//
// `fakeNavigation` replaces parts of "next/navigation", `fakeLink` all of
// "next/link". Both write to the same list, so it does not matter whether a
// press goes through the link itself or through the router.
import {
  createContext,
  use,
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

/** Every navigation asked for since `resetNavigation`. */
export const visits: Visit[] = [];

let address = "/";
let loading: string | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function visit(entry: Visit): void {
  visits.push(entry);
  loading = entry.href;
  tell();
}

/** The page at `href` is there: nothing is loading any more. */
export function arrivedAt(href: string): void {
  address = href;
  loading = null;
  tell();
}

export function resetNavigation(href = "/"): void {
  visits.length = 0;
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
  back: () => undefined,
  forward: () => undefined,
};

const query = () => new URL(address, "http://home.test").searchParams;

export const fakeNavigation = {
  useRouter: () => router,
  usePathname: () => "/",
  useSearchParams: query,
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
    () => loading,
    () => null,
  );
  return { pending: href !== null && now === href };
}

export const fakeLink = { default: FakeLink, useLinkStatus };
