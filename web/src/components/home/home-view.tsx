// Task 452: the home page's map, search bar and list sheet. The selected cafe,
// the sheet's position and the map's padding are kept here, in one place (the
// seam for the cafe sheet, task 127).
//
// Client only in the sense of its state; its first render, with the rows, is in
// the server's HTML. The map is added once the browser knows the width.
"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { SearchBar } from "@/components/home/search-bar";
import { LazyPublicMap } from "@/components/map/map-view";
import type {
  MapCamera,
  MapPadding,
  PublicMapGeoJson,
} from "@/components/map/public-map";
import { SearchNotes } from "@/components/search/search-notes";
import { CafeRow } from "@/components/ui/cafe-row";
import { Sheet, type SheetPosition } from "@/components/ui/sheet";
import { OPENING } from "@/lib/home/opening";
import type { ParsedSearch, Wish } from "@/lib/search/parse";

// Restated here: the module of `HomeCafe` reaches server-only code through a
// type import, and the client-file guard follows type imports too.
interface HomeViewRow {
  id: number;
  name: string;
  area?: string;
  summary?: string;
  wishes?: readonly Wish[];
}

interface HomeViewPin {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  workFriendly: boolean;
}

interface HomeViewProps {
  q: string;
  selectedId: number | null;
  /** Every mapped match. */
  pins: readonly HomeViewPin[];
  /** The first matches, best first. */
  rows: readonly HomeViewRow[];
  /** All matches, drawn as rows or not. */
  total: number;
  /** The search names a place or a cafe, so the map shows its matches. */
  fit: boolean;
  parsed: ParsedSearch;
  textUsed: boolean;
  /** Asked-for wishes that no match is confirmed for. */
  unconfirmed: readonly Wish[];
}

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

/** The part of the map under the search bar and the sheet or panel. */
function covered(wide: boolean, position: SheetPosition): MapPadding {
  if (wide) return { top: 0, right: 0, bottom: 0, left: 428 };
  // A full sheet leaves no map to speak of, so it counts as half.
  return {
    top: 64,
    right: 0,
    bottom: position === "peek" ? 104 : 478,
    left: 0,
  };
}

const cafeHref = (id: number) => `/cafes/${id}`;

/** Where the map should stand for these pins. */
function cameraTarget(pins: readonly HomeViewPin[], fit: boolean) {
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

export function HomeView({
  q,
  selectedId,
  pins,
  rows,
  total,
  fit,
  parsed,
  textUsed,
  unconfirmed,
}: HomeViewProps) {
  const wide = useSyncExternalStore(watchWidth, isWide, unknownWidth);
  const [position, setPosition] = useState<SheetPosition>("half");
  // One camera request for each search: the map is otherwise left alone.
  const [request, setRequest] = useState({ q, key: 0 });
  if (request.q !== q) setRequest({ q, key: request.key + 1 });
  const camera: MapCamera = { key: request.key, ...cameraTarget(pins, fit) };

  const geojson = useMemo<PublicMapGeoJson>(
    () => ({
      type: "FeatureCollection",
      features: pins.map(({ id, name, latitude, longitude, workFriendly }) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [longitude, latitude] },
        properties: { id, name, workFriendly },
      })),
    }),
    [pins],
  );

  const count = `${total.toLocaleString("en-US")} ${total === 1 ? "cafe" : "cafes"}`;

  // The order is that of the Tab key: the search box, the list, the map.
  return (
    <>
      <SearchBar q={q} />
      <Sheet
        label="Cafes nearby"
        position={position}
        onPositionChange={setPosition}
        top={84}
        header={
          <div className="flex items-baseline justify-between gap-3 px-5 pt-1 pb-2 wide:px-5.5 wide:pt-4">
            <h2 className="text-xl">Cafes nearby</h2>
            <p className="text-sm text-muted-foreground">{count}</p>
          </div>
        }
      >
        {/* The room around the rows keeps their rings whole. */}
        <div className="flex flex-col gap-2 px-2.5 pt-1 pb-2.5">
          <div className="flex flex-col gap-1 px-2.5 empty:hidden">
            <SearchNotes parsed={parsed} textUsed={textUsed} />
            {unconfirmed.map((wish) => (
              <p key={wish} className="text-sm text-muted-foreground">
                No cafe here is confirmed {CONFIRMED_AS[wish]} yet.
              </p>
            ))}
          </div>
          {total === 0 &&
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
          {rows.length > 0 && (
            <ul className="flex flex-col gap-2">
              {rows.map(({ id, name, area, summary, wishes }) => (
                <li key={id}>
                  <CafeRow
                    name={name}
                    href={cafeHref(id)}
                    area={area}
                    summary={summary}
                    facts={wishes?.filter(
                      (wish) =>
                        wish === "wifi" ||
                        wish === "outlets" ||
                        wish === "quiet",
                    )}
                    selected={id === selectedId}
                  />
                </li>
              ))}
            </ul>
          )}
          {total > rows.length && (
            <p className="px-2.5 text-sm text-muted-foreground">
              Showing the best {rows.length.toLocaleString("en-US")} of {count}.
              Search a neighborhood to narrow the list.
            </p>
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
            opening={OPENING}
            padding={covered(wide, position)}
            camera={camera}
            geojson={geojson}
            selectedId={selectedId}
            onSelectHref={cafeHref}
          />
        )}
      </div>
    </>
  );
}
