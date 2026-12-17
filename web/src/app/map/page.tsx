// `/map` (task 174): the local cafe map. Work-friendly cafes by default,
// `?show=all` for every eligible cafe with coordinates, `?cafe=<id>` for a
// detail panel under (phone) or beside (wide screen) the map. Server page.
// `PanelIntoView` scrolls the stacked panel into view after a marker tap.
//
// Owner decision 2026-12-17: local only, like the rest of the viewer. Data
// comes from `getDataset()` (fixture by default) reduced to the public
// columns with `toPublicDataset` (task 170); the anon-key reader is not used.
//
// A cafe id that is eligible but not on the work-friendly map switches the
// page to the show-all view, so its marker and panel show. Unknown or
// match-excluded ids show "Cafe not found" and nothing is selected.
import Link from "next/link";
import { DataSourceProblem } from "@/components/data-source-problem";
import {
  Missing,
  PublishedDate,
  SourceLink,
} from "@/components/cafes/EvidenceList";
import { MapView } from "@/components/map/map-view";
import { PanelIntoView } from "@/components/map/panel-into-view";
import { getDataset } from "@/lib/data";
import { mapHref, mapPoints, parseMapQuery, toGeoJson } from "@/lib/map/map";
import { toPublicDataset, type PublicDataset } from "@/lib/public/data";
import {
  publicCafeProfile,
  type PublicCafeProfile,
  type PublicQuote,
} from "@/lib/public/profile";

// Rendered on each request: the data must come from the running server.
export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

/** The public dataset, or the message of a data source problem. */
async function loadPublic(): Promise<PublicDataset | { problem: string }> {
  try {
    return toPublicDataset(await getDataset());
  } catch (error) {
    if (error instanceof Error && error.name === "DataSourceError") {
      return { problem: error.message };
    }
    throw error;
  }
}

function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

const LINK =
  "rounded-sm font-bold underline underline-offset-4 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

function QuoteItem({ quote }: { quote: PublicQuote }) {
  const source = quote.sourceName ?? quote.sourceType;
  return (
    <li className="flex flex-col gap-1">
      <blockquote className="border-l-4 border-border/40 pl-3 text-base break-words">
        {quote.text}
      </blockquote>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        {source === null ? (
          <Missing>source not in the data</Missing>
        ) : (
          <span className="font-bold">{source}</span>
        )}{" "}
        {quote.creator !== null && <span>{quote.creator}</span>}{" "}
        <PublishedDate value={quote.publishedAt} />{" "}
        <SourceLink url={quote.sourceUrl} />
      </p>
    </li>
  );
}

function CafePanel({
  profile,
  closeHref,
}: {
  profile: PublicCafeProfile;
  closeHref: string;
}) {
  const place = [profile.address, profile.borough].filter(
    (part): part is string => part !== null && part.trim() !== "",
  );
  return (
    <section
      aria-labelledby="cafe-panel-name"
      className="flex min-w-0 flex-col gap-4 rounded-lg border-2 border-border bg-card p-4 text-card-foreground"
    >
      <div className="flex items-start justify-between gap-3">
        <h2
          id="cafe-panel-name"
          tabIndex={-1}
          className="scroll-mt-4 rounded-sm text-xl font-extrabold tracking-tight break-words"
        >
          {profile.name}
        </h2>
        <Link href={closeHref} className={`${LINK} shrink-0 text-sm`}>
          Close
        </Link>
      </div>
      <div className="flex flex-col gap-1 text-sm">
        {place.length > 0 ? (
          <p className="break-words">{place.join(", ")}</p>
        ) : (
          <Missing>no address in the data</Missing>
        )}
        {profile.workFriendly === true && (
          <p className="font-bold">Work-friendly</p>
        )}
        {profile.website !== null && (
          <a
            href={profile.website}
            target="_blank"
            rel="noopener noreferrer"
            className={`${LINK} break-all`}
          >
            Website<span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>
      {profile.attributes.length === 0 ? (
        <p className="text-sm">
          <Missing>No quoted evidence for this cafe yet.</Missing>
        </p>
      ) : (
        <ul className="flex flex-col gap-5">
          {profile.attributes.map((attribute) => (
            <li key={attribute.key} className="flex flex-col gap-2">
              <h3 className="flex flex-wrap items-baseline gap-2 font-extrabold">
                {attribute.label}{" "}
                {attribute.values.map((value) => (
                  <span
                    key={value}
                    className="rounded-sm border-2 border-border bg-background px-2 py-0.5 font-mono text-xs font-bold"
                  >
                    {value}
                  </span>
                ))}
              </h3>
              <ul className="flex flex-col gap-3">
                {attribute.quotes.map((quote, index) => (
                  <QuoteItem key={index} quote={quote} />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default async function MapPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const loaded = await loadPublic();
  if ("problem" in loaded)
    return <DataSourceProblem message={loaded.problem} />;

  const query = parseMapQuery(await searchParams);
  const profile =
    query.cafeId === null ? null : publicCafeProfile(loaded, query.cafeId);
  const workFriendly = profile?.workFriendly === true;
  // An eligible cafe not on the work-friendly map switches to show-all.
  const showAll = query.showAll || (profile !== null && !workFriendly);
  const { points, counts } = mapPoints(loaded, { showAll });
  const selectedId = profile?.id ?? null;

  const toggle = showAll
    ? {
        label: "Show work-friendly only",
        // The cafe stays only if it is on the work-friendly map.
        href: mapHref({
          showAll: false,
          cafeId: workFriendly ? selectedId : null,
        }),
      }
    : {
        label: `Show all ${plural(counts.mapped, "cafe", "cafes")}`,
        href: mapHref({ showAll: true, cafeId: selectedId }),
      };
  const viewHref = mapHref({ showAll, cafeId: null });

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-extrabold tracking-tight">Cafe map</h1>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-base">
          <span>
            {showAll
              ? `Showing all ${plural(counts.shown, "cafe", "cafes")}`
              : `Showing ${plural(counts.shown, "work-friendly cafe", "work-friendly cafes")}`}
          </span>{" "}
          <Link href={toggle.href} className={LINK}>
            {toggle.label}
          </Link>
        </p>
      </div>
      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="h-[60vh] min-h-80 min-w-0 lg:h-[70vh]">
          <MapView
            geojson={toGeoJson(points)}
            selectedId={selectedId}
            selectHrefBase={viewHref}
          />
        </div>
        {query.cafeId !== null &&
          (profile === null ? (
            <p role="status" className="text-base font-bold">
              Cafe not found.{" "}
              <Link href={viewHref} className={LINK}>
                Back to the map
              </Link>
            </p>
          ) : (
            <CafePanel profile={profile} closeHref={viewHref} />
          ))}
      </div>
      <PanelIntoView selectedId={selectedId} headingId="cafe-panel-name" />
    </div>
  );
}
