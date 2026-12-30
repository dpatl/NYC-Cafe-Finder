// Task 452: the home page's map, search bar and list sheet. The selected cafe,
// the sheet's position and the map's padding are kept here, in one place (the
// seam for the cafe sheet, task 127).
//
// Task 453: once the map has said what it shows, the list is the matches in the
// uncovered part of it, 30 rows at a time. Where the page was left is kept in
// memory (`lib/home/memory.ts`).
//
// A client component; its rows are in the server's HTML. The map is added once
// the browser knows the width.
"use client";

import Link from "next/link";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
} from "react";
import { flushSync } from "react-dom";
import { SearchBar } from "@/components/home/search-bar";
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
import { cafesInView, middleOf } from "@/lib/home/in-view";
import { recall, remember, rememberScroll } from "@/lib/home/memory";
import { inOpeningArea, OPENING } from "@/lib/home/opening";
import type { ParsedSearch, Wish } from "@/lib/search/parse";

// Restated here: the module of `HomeCafe` reaches server-only code through a
// type import, and the client-file guard follows type imports too.
interface HomeViewCafe {
  id: number;
  name: string;
  area?: string;
  summary?: string;
  wishes?: readonly Wish[];
  latitude: number | null;
  longitude: number | null;
  workFriendly?: boolean;
}

interface HomeViewProps {
  q: string;
  selectedId: number | null;
  /** Every match, best first. */
  cafes: readonly HomeViewCafe[];
  /** The search names a place or a cafe, so the map shows its matches. */
  fit: boolean;
  parsed: ParsedSearch;
  textUsed: boolean;
  /** Asked-for wishes that no match is confirmed for. */
  unconfirmed: readonly Wish[];
}

/** Rows drawn at first, and added by each "Show 30 more". */
const STEP = 30;

/** Completes "No cafe here is confirmed ... yet." */
const CONFIRMED_AS: Readonly<Record<Wish, string>> = {
  quiet: "as quiet",
  outlets: "as having outlets",
  wifi: "as having Wi-Fi",
  laptop: "as laptop friendly",
  seating: "as having plenty of seats",
};

const LINK =
  "inline-flex min-h-11 items-center rounded-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring";

// The same width as `--breakpoint-wide` in globals.css.
const WIDE = "(min-width: 56.25rem)";

function watchWidth(changed: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}
const isWide = () => window.matchMedia(WIDE).matches;
const unknownWidth = () => null;

/**
 * The part of the map under the search bar and the sheet or panel. A full
 * sheet leaves no map to speak of, so it counts as the height it came from.
 */
function covered(wide: boolean, resting: "peek" | "half"): MapPadding {
  if (wide) return { top: 0, right: 0, bottom: 0, left: 428 };
  return {
    top: 64,
    right: 0,
    bottom: resting === "peek" ? 104 : 478,
    left: 0,
  };
}

const cafeHref = (id: number) => `/cafes/${id}`;

type Mapped = HomeViewCafe & { latitude: number; longitude: number };

const isMapped = (cafe: HomeViewCafe): cafe is Mapped =>
  cafe.latitude !== null &&
  cafe.longitude !== null &&
  Math.abs(cafe.latitude) <= 90 &&
  Math.abs(cafe.longitude) <= 180;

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

const sameIds = (
  one: readonly HomeViewCafe[],
  other: readonly HomeViewCafe[],
) => one.length === other.length && one.every((c, i) => c.id === other[i]!.id);

function Rows({
  cafes,
  selectedId,
}: {
  cafes: readonly HomeViewCafe[];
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

export function HomeView({
  q,
  selectedId,
  cafes,
  fit,
  parsed,
  textUsed,
  unconfirmed,
}: HomeViewProps) {
  const wide = useSyncExternalStore(watchWidth, isWide, unknownWidth);
  // Read once: null on a first load, and for another search.
  const [left] = useState(() => recall(q));
  const [position, setPosition] = useState<SheetPosition>(
    left?.position ?? "half",
  );
  const [resting, setResting] = useState(left?.resting ?? "half");
  if (position !== "full" && position !== resting) setResting(position);
  /** What the map last said it shows. */
  const [view, setView] = useState<MapView | null>(left?.view ?? null);
  const [showUnmapped, setShowUnmapped] = useState(left?.showUnmapped ?? false);
  // One camera request for each search: the map is otherwise left alone.
  const [request, setRequest] = useState({
    q,
    key: 0,
    back: left?.view ?? null,
  });
  if (request.q !== q) {
    setRequest({ q, key: request.key + 1, back: null });
    // The view of the search before says nothing about this one.
    setView(null);
    setShowUnmapped(false);
  }

  const pins = useMemo(() => cafes.filter(isMapped), [cafes]);
  const unmapped = useMemo(
    () => cafes.filter((cafe) => !isMapped(cafe)),
    [cafes],
  );
  const listed = useMemo(() => {
    if (view !== null) return cafesInView(pins, view.bounds);
    // Until the map says: all matches, or with no search the opening area.
    return q === "" ? cafes.filter(inOpeningArea) : cafes;
  }, [view, pins, cafes, q]);

  // Other cafes start again from the first rows.
  const [paging, setPaging] = useState(() => ({
    cafes: listed,
    limit: left?.limit ?? STEP,
  }));
  if (!sameIds(paging.cafes, listed)) {
    setPaging({ cafes: listed, limit: STEP });
  }
  const rows = listed.slice(0, paging.limit);

  const back = request.back && {
    center: middleOf(request.back.bounds),
    zoom: request.back.zoom,
  };
  const camera: MapCamera = {
    key: request.key,
    ...(back ?? cameraTarget(pins, fit)),
  };

  const geojson = useMemo<PublicMapGeoJson>(
    () => ({
      type: "FeatureCollection",
      features: pins.map(({ id, name, latitude, longitude, workFriendly }) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [longitude, latitude] },
        properties: { id, name, workFriendly: !!workFriendly },
      })),
    }),
    [pins],
  );

  const scroller = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  /** The focused row or button of the list. */
  const focused = useRef<Element | null>(null);

  useLayoutEffect(() => {
    if (scroller.current && left) scroller.current.scrollTop = left.scroll;
  }, [left]);

  const seen = useRef(paging.cafes);
  useLayoutEffect(() => {
    if (seen.current === paging.cafes) return;
    seen.current = paging.cafes;
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [paging.cafes]);

  // A row or button that had the focus and is gone: not to the page body.
  useLayoutEffect(() => {
    if (focused.current === null || focused.current.isConnected) return;
    focused.current = null;
    if (document.activeElement === document.body) heading.current?.focus();
  });

  useEffect(() => {
    remember({
      q,
      view,
      position,
      resting,
      limit: paging.limit,
      showUnmapped,
      scroll: scroller.current?.scrollTop ?? 0,
    });
  }, [q, view, position, resting, paging, showUnmapped]);

  function showMore() {
    const first = rows.length;
    flushSync(() => setPaging({ ...paging, limit: paging.limit + STEP }));
    list.current?.querySelectorAll("a")[first]?.focus();
  }

  const count =
    view === null
      ? `${number(listed.length)} ${listed.length === 1 ? "cafe" : "cafes"}`
      : `${number(listed.length)} in view`;
  const noMatch = view === null ? listed.length === 0 : cafes.length === 0;

  // The order is that of the Tab key: the search box, the list, the map.
  return (
    <>
      <SearchBar q={q} />
      <Sheet
        label="Cafes nearby"
        position={position}
        onPositionChange={setPosition}
        top={84}
        contentRef={scroller}
        onContentScroll={(event) =>
          rememberScroll(event.currentTarget.scrollTop)
        }
        header={
          <div className="flex items-baseline justify-between gap-3 px-5 pt-1 pb-2 wide:px-5.5 wide:pt-4">
            <h2
              ref={heading}
              tabIndex={-1}
              className="rounded-sm text-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Cafes nearby
            </h2>
            <p
              aria-live="polite"
              aria-atomic="true"
              className="text-sm text-muted-foreground"
            >
              {count}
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
            <SearchNotes parsed={parsed} textUsed={textUsed} />
            {unconfirmed.map((wish) => (
              <p key={wish} className="text-sm text-muted-foreground">
                No cafe here is confirmed {CONFIRMED_AS[wish]} yet.
              </p>
            ))}
          </div>
          {noMatch &&
            (q === "" ? (
              <p className="px-2.5">There are no cafes to list here yet.</p>
            ) : (
              <div className="px-2.5">
                <p>No cafes match this search.</p>
                <Link href="/" className={LINK}>
                  Show all cafes
                </Link>
              </div>
            ))}
          {view !== null && listed.length === 0 && pins.length > 0 && (
            <p className="px-2.5">No cafes here. Try zooming out.</p>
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
          {view !== null && q !== "" && unmapped.length > 0 && (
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
      {/* Under the search bar and the sheet. */}
      <div className="fixed inset-0 z-0">
        {wide !== null && (
          <LazyPublicMap
            fullScreen
            opening={back ?? OPENING}
            padding={covered(wide, resting)}
            camera={camera}
            onView={setView}
            geojson={geojson}
            selectedId={selectedId}
            onSelectHref={cafeHref}
          />
        )}
      </div>
    </>
  );
}
