// Task 452: the home page's map, search bar and list sheet. The sheet's
// position and the map's padding are kept here, in one place.
//
// Task 461: the layout of `/` and `/cafes/<id>` draws this view, so it stays
// mounted from one to the other. The address says which cafe is open; its page
// is `children`, which holds the cafe's sheet, in place of the list. The list
// keeps what it showed, and where it stood, while the map goes to the cafe.
//
// Task 462: a cafe opened from the list adds a history entry, one opened from
// another cafe takes its place, so Back leads to the list in one step. Back,
// Close and Escape bring the list back as it was left, with the map and the
// focus. All that is remembered for it is in this component.
//
// Task 453: once the map has said what it shows, the list is the matches in the
// uncovered part of it, 30 rows at a time. Where the page was left is kept in
// memory (`lib/home/memory.ts`).
//
// Task 457: with few or no cafes in view and a filter on, the list offers to
// show the nearest matches or to drop a filter; with none anywhere, to clear
// all; with nothing on and nothing in view, the way back to where it opens.
//
// Task 455: the search box and the chips filter the pins and the list here, in
// the browser. The address alone says what is on (`lib/home/home-state.ts`); it
// is written with `window.history`, so that nothing is asked of the server.
//
// Task 458: "Near me" (the chip, or a search that says so) asks for the
// visitor's location, moves the map there and draws a dot. The chip is on while
// the map's uncovered part is centered on it, but not after a failed request
// (task 519). The location is only in memory.
//
// A client component; its rows are in the server's HTML. The map is added once
// the browser knows the width.
"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { CafeSheetHost } from "@/components/home/cafe-sheet";
import { ChipRow } from "@/components/home/chip-row";
import { LocationLine } from "@/components/home/location-line";
import { SearchBar } from "@/components/home/search-bar";
import { useLocation } from "@/components/home/use-location";
import { LazyPublicMap } from "@/components/map/map-view";
import type {
  MapCamera,
  MapPadding,
  MapView,
  PublicMapGeoJson,
} from "@/components/map/public-map";
import { SearchNotes } from "@/components/search/search-notes";
import { Button } from "@/components/ui/button";
import { CafeRow } from "@/components/ui/cafe-row";
import { Sheet, type SheetPosition } from "@/components/ui/sheet";
import type { HomeCafe } from "@/lib/home/home-cafe";
import {
  chipsOn,
  homeStateHref,
  matches,
  nameWordsIgnored,
  readHomeState,
  turnOff,
  turnOn,
  unconfirmedWishes,
  type ChipsOn,
  type HomeState,
  type StoredChip,
} from "@/lib/home/home-state";
import {
  cafesInView,
  middleOf,
  nearestTo,
  type ViewBox,
} from "@/lib/home/in-view";
import {
  recall,
  recallView,
  remember,
  rememberScroll,
  rememberView,
} from "@/lib/home/memory";
import { isCentredOn, NEAR_ZOOM } from "@/lib/home/near";
import { WIDE } from "@/lib/home/wide";
import { inOpeningArea, OPENING } from "@/lib/home/opening";
import { parseSearch, type Wish } from "@/lib/search/parse";
import { cafeIdOf } from "@/lib/site";

interface HomeViewProps {
  /** The page: the home's heading, or the open cafe's sheet. */
  children?: ReactNode;
  /** Every cafe, in the order of a search that asks for nothing. */
  cafes: readonly HomeCafe[];
}

/**
 * Whether the search bar and the chips stay while a cafe is open. They do not,
 * as in the picked picture; opportunity 140 asks the owner.
 */
const SEARCH_WITH_CAFE = false;

/** The least zoom at which a cafe is shown. */
const CAFE_ZOOM = 15;

/** Rows drawn at first, and added by each "Show 30 more". */
const STEP = 30;

/** With this many in view or fewer, ways on to more are offered. */
const FEW = 2;
const NEAREST = 5;
const MOST_DROPS = 3;

/** Completes "No cafe here is confirmed ... yet." */
const CONFIRMED_AS: Readonly<Record<Wish, string>> = {
  quiet: "as quiet",
  outlets: "as having outlets",
  wifi: "as having Wi-Fi",
  laptop: "as laptop friendly",
  seating: "as having plenty of seats",
};

/** A long name in a button wraps. */
const OFFER =
  "h-auto min-h-11.5 max-w-full py-2 wrap-anywhere whitespace-normal";

const LINK =
  "inline-flex min-h-11 items-center rounded-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring";

function watchWidth(changed: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}
const isWide = () => window.matchMedia(WIDE).matches;
const unknownWidth = () => null;

function watchHeight(changed: () => void): () => void {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
}
const windowHeight = () => window.innerHeight;
const unknownHeight = () => 0;

/** On a phone, px from the top: the ends of the search bar and the chip row. */
const BAR_END = 64;
const CHIPS_END = 116;
/** The least px of map between the chip row and the sheet. */
const LEAST_ROOM = 24;

/**
 * The part of the map under the search bar, the chip row and the sheet or
 * panel. A full sheet leaves no map to speak of, so it counts as the height it
 * came from. On a short phone the half sheet leaves almost nothing under the
 * chips; their share then gives way, so that a search can still be fitted.
 */
function covered(
  wide: boolean,
  height: number,
  resting: "peek" | "half",
): MapPadding {
  if (wide) return { top: 0, right: 0, bottom: 0, left: 428 };
  const bottom = resting === "peek" ? 104 : 478;
  const top = Math.max(
    BAR_END,
    Math.min(CHIPS_END, height - bottom - LEAST_ROOM),
  );
  return { top, right: 0, bottom, left: 0 };
}

/** The same under an open cafe's sheet or panel. */
function coveredByCafe(
  wide: boolean,
  height: number,
  reach: number,
): MapPadding {
  if (wide) return covered(wide, height, "half");
  const top = SEARCH_WITH_CAFE
    ? Math.max(BAR_END, Math.min(CHIPS_END, height - reach - LEAST_ROOM))
    : 0;
  return { top, right: 0, bottom: reach, left: 0 };
}

const cafeHref = (id: number) => `/cafes/${id}`;

/** Where Escape is not the cafe's: a text field or a menu has its own use. */
const OWN_ESCAPE =
  'input, textarea, select, [contenteditable], [role="menu"], [role="listbox"], [role="dialog"]';

type Mapped = HomeCafe & { latitude: number; longitude: number };

const isMapped = (cafe: HomeCafe): cafe is Mapped =>
  cafe.latitude !== null &&
  cafe.longitude !== null &&
  Math.abs(cafe.latitude) <= 90 &&
  Math.abs(cafe.longitude) <= 180;

/** Where the map stands for a view it has shown before. */
const standingAt = (view: { bounds: ViewBox; zoom: number }) => ({
  center: middleOf(view.bounds),
  zoom: view.zoom,
});

/** Where Back or Forward takes the map, and what the list shows until then. */
interface Travel {
  q: string;
  view: MapView | null;
  target: ReturnType<typeof cameraTarget>;
}

/** A search that names a place or a cafe moves the map. */
function movesMap(cafes: readonly HomeCafe[], state: HomeState): boolean {
  const { places, text } = parseSearch(state.q);
  return (
    places.length > 0 || (text.length > 0 && !nameWordsIgnored(cafes, state))
  );
}

/** A query string as `readHomeState` takes it. */
function stateOf(query: URLSearchParams): HomeState {
  return readHomeState(
    Object.fromEntries(
      [...new Set(query.keys())].map((name) => {
        const all = query.getAll(name);
        return [name, all.length === 1 ? all[0] : all];
      }),
    ),
  );
}

/** The state of the address now: a press may come before the next drawing. */
const stateNow = () => stateOf(new URLSearchParams(window.location.search));

/** The fixed chips that filter, with their text. */
const FILTER_CHIPS = [
  ["wifi", "Wi-Fi"],
  ["outlets", "Outlets"],
  ["quiet", "Quiet"],
] as const;

const LIST = new Intl.ListFormat("en-GB", { type: "conjunction" });

/** What is on, in words, such as "Wi-Fi and outlets in Williamsburg". */
function saidOn({ on, extra }: ChipsOn, nameLeftOut: boolean): string {
  const wishes: string[] = [
    ...FILTER_CHIPS.filter(([key]) => on[key]).map(([key, label]) =>
      key === "wifi" ? label : label.toLowerCase(),
    ),
    ...extra
      .filter(({ kind }) => kind === "wish")
      .map(({ label }) => label.toLowerCase()),
  ];
  const places = extra
    .filter(({ kind }) => kind === "place")
    .map(({ label }) => label);
  const name = nameLeftOut ? undefined : extra.find((c) => c.kind === "text");
  if (name) wishes.push(`“${name.label.slice("Name: ".length)}”`);
  let said = LIST.format(wishes);
  if (places.length > 0) {
    const where = places.join(" or ");
    said = said === "" ? where : `${said} in ${where}`;
  }
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/** Where the map should stand for these pins. */
function cameraTarget(pins: readonly Mapped[], fit: boolean) {
  if (!fit || pins.length === 0) return OPENING;
  const lngs = pins.map(({ longitude }) => longitude);
  const lats = pins.map(({ latitude }) => latitude);
  return {
    bounds: {
      west: Math.min(...lngs),
      south: Math.min(...lats),
      east: Math.max(...lngs),
      north: Math.max(...lats),
    },
  };
}

const sameIds = (one: readonly HomeCafe[], other: readonly HomeCafe[]) =>
  one.length === other.length && one.every((c, i) => c.id === other[i]!.id);

function Rows({
  cafes,
  selectedId,
}: {
  cafes: readonly HomeCafe[];
  selectedId: number | null;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {cafes.map(({ id, name, area, summary, wishes }) => (
        <li key={id}>
          <CafeRow
            name={name}
            href={cafeHref(id)}
            area={area}
            summary={summary}
            facts={wishes?.filter(
              (wish) =>
                wish === "wifi" || wish === "outlets" || wish === "quiet",
            )}
            selected={id === selectedId}
          />
        </li>
      ))}
    </ul>
  );
}

const number = (value: number) => value.toLocaleString("en-US");

export function HomeView({ children, cafes }: HomeViewProps) {
  const wide = useSyncExternalStore(watchWidth, isWide, unknownWidth);
  const height = useSyncExternalStore(watchHeight, windowHeight, unknownHeight);
  const pathname = usePathname();
  const selectedId = cafeIdOf(pathname);
  const cafeOpen = selectedId !== null;
  const searchHidden = cafeOpen && !SEARCH_WITH_CAFE;
  const selected = useMemo(
    () => cafes.find(({ id }) => id === selectedId),
    [cafes, selectedId],
  );
  /** Where the open cafe is, if it is on the map. */
  const place = selected !== undefined && isMapped(selected) ? selected : null;
  // A cafe's address has no search: the one of the list behind it is kept.
  const params = useSearchParams();
  const [kept, setKept] = useState(cafeOpen ? "" : params.toString());
  const query = cafeOpen ? kept : params.toString();
  if (query !== kept) setKept(query);
  const state = useMemo(() => stateOf(new URLSearchParams(query)), [query]);
  const { q } = state;
  const chips = useMemo(() => chipsOn(state), [state]);
  const found = useMemo(() => matches(cafes, state), [cafes, state]);
  const parsed = useMemo(() => parseSearch(q), [q]);
  const ignored = useMemo(() => nameWordsIgnored(cafes, state), [cafes, state]);
  const unconfirmed = useMemo(
    () => unconfirmedWishes(cafes, state),
    [cafes, state],
  );
  const wishOn =
    FILTER_CHIPS.some(([key]) => chips.on[key]) ||
    chips.extra.some(({ kind }) => kind === "wish");
  /** Something is on that the list is filtered or searched by. */
  const filtering = wishOn || chips.extra.length > 0;

  // Read once: null on a first load, and for another search.
  const [left] = useState(() => recall(q));
  const [position, setPosition] = useState<SheetPosition>(
    left?.position ?? "half",
  );
  const [resting, setResting] = useState(left?.resting ?? "half");
  if (position !== "full" && position !== resting) setResting(position);
  /** What the map last said it shows; also kept for the event handlers. */
  const [view, setView] = useState<MapView | null>(left?.view ?? null);
  const viewNow = useRef(view);
  const showView = useCallback((next: MapView | null) => {
    viewNow.current = next;
    setView(next);
  }, []);
  // The list keeps its view while a cafe is open. The zoom is still followed,
  // as a cafe opens at the zoom the map has.
  const [zoom, setZoom] = useState(left?.view?.zoom ?? CAFE_ZOOM);
  const latestView = useRef<MapView | null>(null);
  /** The map has said where the last camera request took it. */
  const arrived = useRef(false);
  const openRef = useRef(cafeOpen);
  /** The move Back or Forward asked for while a cafe was still drawn. */
  const [awaited, setAwaited] = useState<Travel | null>(null);
  const seeView = useCallback(
    (next: MapView) => {
      latestView.current = next;
      arrived.current = true;
      setZoom(next.zoom);
      if (!openRef.current) showView(next);
    },
    [showView],
  );
  // Before the map's own effects, which may report as the list comes back.
  useLayoutEffect(() => {
    openRef.current = cafeOpen;
  }, [cafeOpen]);
  const [showUnmapped, setShowUnmapped] = useState(left?.showUnmapped ?? false);
  /** How often "Clear all" has emptied the search box. */
  const [cleared, setCleared] = useState(0);

  const pins = useMemo(() => found.filter(isMapped), [found]);
  const unmapped = useMemo(
    () => found.filter((cafe) => !isMapped(cafe)),
    [found],
  );
  const listed = useMemo(() => {
    if (view !== null) return cafesInView(pins, view.bounds, view.hidden);
    // Until the map says: all matches, or with nothing asked the opening area.
    return q === "" && !filtering ? found.filter(inOpeningArea) : found;
  }, [view, pins, found, q, filtering]);

  // Other cafes start again from the first rows.
  const [paging, setPaging] = useState(() => ({
    cafes: listed,
    limit: left?.limit ?? STEP,
  }));
  if (!sameIds(paging.cafes, listed)) {
    setPaging({ cafes: listed, limit: STEP });
  }
  const rows = listed.slice(0, paging.limit);

  /** A filter is on and the map, which has said what it shows, has few. */
  const short = view !== null && filtering && listed.length <= FEW;
  // How many would be in view without each filter: only those that add any.
  // Worked out only when the list is short (up to 55 ms with several filters).
  const drops = useMemo(() => {
    if (!short) return [];
    const filters = [
      ...FILTER_CHIPS.filter(([key]) => chips.on[key]),
      ...chips.extra.map(({ key, kind, label }) => [
        key,
        kind === "text" ? `“${label.slice("Name: ".length)}”` : label,
      ]),
    ] as (readonly [key: string, label: string])[];
    return filters
      .map(([key, label]) => {
        const without = matches(cafes, turnOff(state, key)).filter(isMapped);
        const count = cafesInView(without, view.bounds, view.hidden).length;
        return { key, label, count };
      })
      .filter(({ count }) => count > listed.length)
      .sort((one, other) => other.count - one.count)
      .slice(0, MOST_DROPS);
  }, [short, chips, cafes, state, view, listed]);
  /** N of "Show the nearest N"; 0 when every pin that matches is in view. */
  const nearest =
    short && pins.length > listed.length ? Math.min(NEAREST, pins.length) : 0;

  // The map moves only for a new key: on the first load, a search that names a
  // place or a cafe, and Back or Forward. Never for a chip.
  const [opening] = useState(() => {
    if (place !== null) {
      const center: [number, number] = [place.longitude, place.latitude];
      return { center, zoom: CAFE_ZOOM };
    }
    return left?.view ? standingAt(left.view) : OPENING;
  });
  const [camera, setCamera] = useState<MapCamera>(() => ({
    key: 0,
    ...(place !== null || left?.view
      ? opening
      : cameraTarget(pins, movesMap(cafes, state))),
  }));

  // Before the map's own effect, which may be there at once.
  useLayoutEffect(() => {
    arrived.current = false;
  }, [camera]);

  /** How far the open cafe's sheet reaches, once it has measured itself. */
  const [sheetReach, setSheetReach] = useState<{
    id: number;
    px: number;
  } | null>(null);
  const onReach = useCallback((id: number, px: number) => {
    setSheetReach((old) =>
      old?.id === id && old.px === px ? old : { id, px },
    );
  }, []);
  if (!cafeOpen && sheetReach !== null) setSheetReach(null);
  const reach = sheetReach?.id === selectedId ? sheetReach.px : null;
  // Once for each cafe that is opened, when its sheet is measured: the padding
  // of that drawing is then the one the move uses.
  const [movedTo, setMovedTo] = useState<number | null>(null);
  if (!cafeOpen && movedTo !== null) setMovedTo(null);
  if (reach !== null && movedTo !== selectedId) {
    setMovedTo(selectedId);
    if (place !== null) {
      setCamera({
        key: Number(camera.key) + 1,
        center: [place.longitude, place.latitude],
        zoom: Math.max(zoom, CAFE_ZOOM),
      });
    }
  }

  /** Where the visitor was found to be. */
  const [here, setHere] = useState<[number, number] | null>(null);
  const goHere = useCallback((place: [number, number]) => {
    setHere(place);
    setCamera(({ key }) => ({
      key: Number(key) + 1,
      center: place,
      zoom: NEAR_ZOOM,
    }));
  }, []);
  const location = useLocation(goHere);
  // Off after a failed request, until one succeeds: never on beside its line.
  const near =
    !location.failed &&
    here !== null &&
    view !== null &&
    isCentredOn(view, here);
  // A location that arrives late must not take the map from an open cafe.
  const { stop: stopLocating } = location;
  useEffect(() => {
    if (cafeOpen) stopLocating();
  }, [cafeOpen, stopLocating]);

  /** The height of the open cafe's sheet, on a phone. */
  const [cafeSheet, setCafeSheet] = useState<SheetPosition>("half");
  // What the way to a cafe and back needs to know, set as the address changes.
  const [opened, setOpened] = useState(() => ({
    id: selectedId,
    /** The history entry before the open cafe is the list. */
    fromList: false,
    /** The list's last camera request, for when the map had not said. */
    camera,
    /** Coming back to the list moved the map to where it was. */
    restored: false,
    /** The address has changed since the page was opened. */
    moved: false,
  }));
  if (opened.id !== selectedId) {
    const fromList = opened.id === null;
    const back = selectedId === null;
    // To another search, as Back found it; else to the list as it was left.
    const travel = !back
      ? null
      : awaited?.q === q
        ? awaited
        : opened.fromList
          ? { view, target: view ? standingAt(view) : opened.camera }
          : null;
    setOpened({
      id: selectedId,
      fromList: !back && (fromList || opened.fromList),
      camera: fromList ? camera : opened.camera,
      restored: travel !== null,
      moved: true,
    });
    if (fromList) setCafeSheet("half");
    else if (cafeSheet === "peek") setCafeSheet("half");
    if (back) setAwaited(null);
    if (travel !== null) {
      // In the same drawing as the list's padding.
      setView(travel.view);
      setCamera(({ key }) => ({ ...travel.target, key: Number(key) + 1 }));
    }
  }
  useLayoutEffect(() => {
    viewNow.current = view;
  }, [view]);

  const router = useRouter();
  /** A step to the list has been asked for and has not been taken. */
  const closing = useRef(false);
  useEffect(() => {
    closing.current = false;
  }, [selectedId]);
  const close = useCallback(() => {
    // Pressed again before the list is drawn: not a second step.
    if (closing.current) return;
    if (cafeIdOf(window.location.pathname) === null) return;
    closing.current = true;
    if (opened.fromList) window.history.back();
    else router.replace("/", { scroll: false });
  }, [opened.fromList, router]);

  /** A pin: from the list a new entry, from a cafe in that cafe's place. */
  function openPin(id: number) {
    const fromList = cafeIdOf(window.location.pathname) === null;
    // Next drops a step to `/` that is still on its way. The open cafe's own pin
    // then changes no address, so nothing else would let Close work again.
    if (!opened.fromList) closing.current = false;
    router[fromList ? "push" : "replace"](cafeHref(id), { scroll: false });
  }

  const mapBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!cafeOpen) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.repeat || event.defaultPrevented) {
        return;
      }
      const on = event.target as Element;
      if (on.closest(OWN_ESCAPE)) return;
      // The only sheet is the cafe's.
      const inSheet = on.closest('[data-slot="sheet"]') !== null;
      if (!inSheet && !mapBox.current?.contains(on)) return;
      event.preventDefault();
      close();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [cafeOpen, close]);

  /** The search of the history entry that is shown. */
  const entry = useRef(q);

  function write(next: HomeState) {
    const href = homeStateHref(next);
    const here = window.location.pathname + window.location.search;
    // A new search is a new entry; a chip replaces the one there is.
    const push = next.q !== entry.current && href !== here;
    entry.current = next.q;
    // Not `history.state`: Next would then not see the new address.
    window.history[push ? "pushState" : "replaceState"](null, "", href);
  }

  function search(text: string) {
    const next = readHomeState({ q: text, with: stateNow().with.join(",") });
    rememberView(entry.current, viewNow.current);
    write(next);
    setShowUnmapped(false);
    const target = matches(cafes, next).filter(isMapped);
    const moves = movesMap(cafes, next) && target.length > 0;
    if (moves) {
      // The view of the search before says nothing about this one.
      showView(null);
      setCamera(({ key }) => ({
        key: Number(key) + 1,
        ...cameraTarget(target, true),
      }));
    }
    // "Near me" asks; else a search that moves the map ends a wait for it.
    if (parseSearch(next.q).nearMe) location.locate();
    else if (moves) location.stop();
    else location.dismiss();
    // A phone's keyboard goes away, as it did when the page was loaded.
    if (!isWide()) heading.current?.focus();
  }

  /** A chip: it replaces the entry, also when it takes a word from the box. */
  function change(next: HomeState) {
    entry.current = next.q;
    write(next);
    location.dismiss();
  }

  function toggle(chip: StoredChip) {
    const now = stateNow();
    change(chipsOn(now).on[chip] ? turnOff(now, chip) : turnOn(now, chip));
  }

  /** "Clear all": every filter and the box; the map stays. */
  function clearAll(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    rememberView(entry.current, viewNow.current);
    write({ q: "", with: [] });
    setCleared((times) => times + 1);
    setShowUnmapped(false);
    heading.current?.focus();
  }

  /** Turns one filter off; the map stays. */
  function drop(key: string) {
    change(turnOff(stateNow(), key));
    heading.current?.focus();
  }

  /** The map goes there; the list follows when it has arrived. */
  function moveTo(target: ReturnType<typeof cameraTarget>) {
    setCamera(({ key }) => ({ key: Number(key) + 1, ...target }));
    heading.current?.focus();
  }

  function showNearest() {
    if (view === null) return;
    const middle = middleOf(view.bounds);
    moveTo(cameraTarget(nearestTo(pins, middle, NEAREST), true));
  }

  // A navigation that brought another search from outside (a link of Next's):
  // the map goes where that search would open.
  useEffect(() => {
    // Not for this view's own writes, nor for a drawing behind the address.
    if (q === entry.current || q !== stateNow().q) return;
    entry.current = q;
    setShowUnmapped(false);
    showView(null);
    setCamera(({ key }) => ({
      key: Number(key) + 1,
      ...cameraTarget(pins, movesMap(cafes, state)),
    }));
  }, [q, state, pins, cafes, showView]);

  const goBackTo = useCallback(
    ({ view, target }: Travel) => {
      showView(view);
      setCamera(({ key }) => ({ key: Number(key) + 1, ...target }));
    },
    [showView],
  );

  // Back and Forward: the map goes to where that search was left.
  useEffect(() => {
    function travelled() {
      closing.current = false;
      if (window.location.pathname !== "/") return;
      const next = stateNow();
      const from = entry.current;
      // Back from a cafe: the list is as it was, and the map stays.
      if (next.q === from) return;
      entry.current = next.q;
      rememberView(from, viewNow.current);
      setShowUnmapped(false);
      setAwaited(null);
      const saved = recallView(next.q);
      const pins = matches(cafes, next).filter(isMapped);
      if (saved === null && !(movesMap(cafes, next) && pins.length)) return;
      const travel: Travel = {
        q: next.q,
        view: saved,
        target: saved ? standingAt(saved) : cameraTarget(pins, true),
      };
      // The cafe's sheet still covers its part of the map, and the list's
      // another: the move waits until the list is drawn.
      if (openRef.current) setAwaited(travel);
      else goBackTo(travel);
    }
    window.addEventListener("popstate", travelled);
    return () => window.removeEventListener("popstate", travelled);
  }, [cafes, showView, goBackTo]);

  const geojson = useMemo<PublicMapGeoJson>(
    () => ({
      type: "FeatureCollection",
      // The open cafe has its pin, also when the filters leave it out.
      features: (place === null || pins.some(({ id }) => id === place.id)
        ? pins
        : [...pins, place]
      ).map(({ id, name, latitude, longitude, workFriendly }) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [longitude, latitude] },
        properties: { id, name, workFriendly: !!workFriendly },
      })),
    }),
    [pins, place],
  );

  const scroller = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  /** The focused row or button of the list. */
  const focused = useRef<Element | null>(null);

  /** Where the list's scroll stands, also while it is not drawn. */
  const scrolled = useRef(left?.scroll ?? 0);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scrolled.current;
  }, [cafeOpen]);

  const seen = useRef(paging.cafes);
  useLayoutEffect(() => {
    if (seen.current === paging.cafes) return;
    seen.current = paging.cafes;
    scrolled.current = 0;
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [paging.cafes]);

  // A row or button that had the focus and is gone: not to the page body.
  useLayoutEffect(() => {
    if (focused.current === null || focused.current.isConnected) return;
    focused.current = null;
    if (document.activeElement === document.body) heading.current?.focus();
  });

  /** A cafe's row in the list, if it can take the focus. */
  const rowOf = useCallback((id: number) => {
    const row = scroller.current?.querySelector<HTMLElement>(
      `a[href="${cafeHref(id)}"]`,
    );
    // The rows of a sheet at peek are inert.
    return row && !row.closest("[inert]") ? row : null;
  }, []);

  /** The closed cafe, until the list shows what the map shows. */
  const lookFor = useRef<number | null>(null);
  useEffect(() => {
    const id = lookFor.current;
    if (id === null) return;
    // While the map still moves, another view follows.
    if (arrived.current) lookFor.current = null;
    // Only from the heading: the visitor may have gone elsewhere since. The list
    // starts at its top here, so the row is brought into sight.
    if (document.activeElement === heading.current) rowOf(id)?.focus();
  }, [view, rowOf]);

  // Back from a cafe. The focus goes to its row, else to the list's heading.
  // Where the map was not moved back, it stays at the cafe, and the list has yet
  // to take what it shows: the row is looked for once more then. A desktop's
  // panel covers what the cafe's did, so the map has nothing new to say and the
  // list takes what it said last.
  const wasOpen = useRef(selectedId);
  useEffect(() => {
    const closed = wasOpen.current;
    wasOpen.current = selectedId;
    if (selectedId !== null) lookFor.current = null;
    if (closed === null || selectedId !== null) return;
    (rowOf(closed) ?? heading.current)?.focus({ preventScroll: true });
    if (opened.restored) return;
    lookFor.current = closed;
    if (wide && latestView.current) showView(latestView.current);
  }, [selectedId, opened.restored, wide, showView, rowOf]);

  useEffect(() => {
    remember({
      q,
      view,
      position,
      resting,
      limit: paging.limit,
      showUnmapped,
      scroll: scrolled.current,
    });
  }, [q, view, position, resting, paging, showUnmapped]);

  function showMore() {
    const first = rows.length;
    flushSync(() => setPaging({ ...paging, limit: paging.limit + STEP }));
    list.current?.querySelectorAll("a")[first]?.focus();
  }

  const one = listed.length === 1;
  const title = filtering
    ? `${number(listed.length)} ${one ? "match" : "matches"}`
    : "Cafes nearby";
  const beside = filtering
    ? saidOn(chips, ignored)
    : view === null
      ? `${number(listed.length)} ${one ? "cafe" : "cafes"}`
      : `${number(listed.length)} in view`;
  const asked = q !== "" || filtering;
  const noMatch = view === null ? listed.length === 0 : found.length === 0;
  const nowhere = asked && found.length === 0;
  const noneHere = view !== null && listed.length === 0 && found.length > 0;

  const sheetHost = useMemo(
    () => ({
      closeHref: homeStateHref(stateOf(new URLSearchParams(query))),
      top: SEARCH_WITH_CAFE ? 84 : 20,
      onReach,
      position: cafeSheet,
      onPositionChange: setCafeSheet,
      onClose: (event: MouseEvent) => {
        // The link opens elsewhere with these, as any link does.
        const { metaKey, ctrlKey, shiftKey, altKey } = event;
        if (metaKey || ctrlKey || shiftKey || altKey) return;
        event.preventDefault();
        close();
      },
      // Not for the cafe that the page was opened at.
      focusName: opened.moved,
    }),
    [query, onReach, cafeSheet, close, opened.moved],
  );

  // No such cafe: the page is the not-found one, alone. Next draws it inside
  // this layout, so the list and the map have to leave it.
  if (pathname !== "/" && selected === undefined) return children;

  // The order is that of the Tab key: the search box, the list or the cafe,
  // the map.
  return (
    <>
      <CafeSheetHost value={sheetHost}>{children}</CafeSheetHost>
      {!searchHidden && (
        <>
          <SearchBar
            q={q}
            tapped={state.with}
            cleared={cleared}
            onSearch={search}
          />
          <ChipRow
            on={chips.on}
            extra={chips.extra}
            onToggle={toggle}
            onRemove={(key) => change(turnOff(stateNow(), key))}
            near={near}
            locating={location.status === "waiting"}
            onNear={location.locate}
          />
          <LocationLine status={location.status} centred={near} />
        </>
      )}
      {!cafeOpen && (
        <Sheet
          label="Cafes nearby"
          position={position}
          onPositionChange={setPosition}
          top={84}
          contentRef={scroller}
          onContentScroll={(event) => {
            scrolled.current = event.currentTarget.scrollTop;
            rememberScroll(scrolled.current);
          }}
          header={
            // One region, there from the start, so that a new count is said.
            <div
              aria-live="polite"
              aria-atomic="true"
              className="flex items-baseline justify-between gap-3 px-5 pt-1 pb-2 wide:px-5.5 wide:pt-4"
            >
              <h2
                ref={heading}
                tabIndex={-1}
                className="flex-none rounded-sm text-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {title}
              </h2>
              <p className="min-w-0 truncate text-sm text-muted-foreground">
                {beside}
              </p>
            </div>
          }
        >
          {/* The room around the rows keeps their rings whole. */}
          <div
            className="flex flex-col gap-2 px-2.5 pt-1 pb-2.5"
            onFocus={(event: FocusEvent) => (focused.current = event.target)}
            // Not called for an element that React removes.
            onBlur={() => (focused.current = null)}
          >
            <div className="flex flex-col gap-1 px-2.5 empty:hidden">
              {wishOn && (
                <p className="text-sm text-muted-foreground">
                  Showing only cafes where this is confirmed. Others may have it
                  too.
                </p>
              )}
              {chips.hoursUnknown && (
                <p className="text-sm text-muted-foreground">
                  We have no opening hours yet, so this list is not filtered by
                  them.
                </p>
              )}
              <SearchNotes
                parsed={parsed}
                textUsed={parsed.text.length > 0 && !ignored}
              />
              {unconfirmed.map((wish) => (
                <p key={wish} className="text-sm text-muted-foreground">
                  No cafe here is confirmed {CONFIRMED_AS[wish]} yet.
                </p>
              ))}
            </div>
            {noMatch && !asked && (
              <p className="px-2.5">There are no cafes to list here yet.</p>
            )}
            {nowhere && <p className="px-2.5">No cafes match this search.</p>}
            {noneHere && (
              <p className="px-2.5">
                {filtering ? "No matches here." : "No cafes here."}
              </p>
            )}
            {rows.length > 0 && (
              <div ref={list}>
                <Rows cafes={rows} selectedId={selectedId} />
              </div>
            )}
            {listed.length > rows.length && (
              <Button
                variant="secondary"
                size="touch"
                className="self-center"
                onClick={showMore}
              >
                Show {STEP} more
              </Button>
            )}
            {/* The ways on: under the rows, the main one first. */}
            <div className="flex flex-col items-center gap-2 px-2.5 empty:hidden">
              {nearest > 0 && (
                <Button size="touch" className={OFFER} onClick={showNearest}>
                  Show the nearest {nearest === 1 ? "match" : nearest}
                </Button>
              )}
              {noneHere && !filtering && (
                <Button
                  size="touch"
                  className={OFFER}
                  onClick={() => moveTo(OPENING)}
                >
                  Back to New York cafes
                </Button>
              )}
              {drops.map(({ key, label, count }) => (
                <Button
                  key={key}
                  variant="secondary"
                  size="touch"
                  className={OFFER}
                  onClick={() => drop(key)}
                >
                  Drop {label} ({number(count)})
                </Button>
              ))}
              {nowhere && (
                // Not a `Link`: that would ask the server for the page.
                // eslint-disable-next-line @next/next/no-html-link-for-pages
                <a href="/" className={LINK} onClick={clearAll}>
                  Clear all
                </a>
              )}
            </div>
            {view !== null && asked && unmapped.length > 0 && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-x-3 px-2.5 text-sm text-muted-foreground">
                  <p>
                    {unmapped.length === 1
                      ? "1 matching cafe is not on the map."
                      : `${number(unmapped.length)} matching cafes are not on the map.`}
                  </p>
                  <button
                    type="button"
                    aria-expanded={showUnmapped}
                    className={LINK}
                    onClick={() => setShowUnmapped(!showUnmapped)}
                  >
                    {showUnmapped ? "Hide" : "Show"}{" "}
                    {unmapped.length === 1 ? "it" : "them"}
                  </button>
                </div>
                {showUnmapped && (
                  <Rows cafes={unmapped} selectedId={selectedId} />
                )}
              </>
            )}
            <Link
              href="/cafes"
              prefetch={false}
              className={`${LINK} self-center px-2.5 text-sm text-muted-foreground`}
            >
              Owner
            </Link>
          </div>
        </Sheet>
      )}
      {/* Under the search bar, the chips and the sheet. */}
      <div ref={mapBox} className="fixed inset-0 z-0">
        {wide !== null && (
          <LazyPublicMap
            fullScreen
            opening={opening}
            padding={
              reach === null
                ? covered(wide, height, resting)
                : coveredByCafe(wide, height, reach)
            }
            camera={camera}
            onView={seeView}
            geojson={geojson}
            here={here ?? undefined}
            selectedId={selectedId}
            onSelectHref={cafeHref}
            onSelect={openPin}
            focusSelected
          />
        )}
      </div>
    </>
  );
}
