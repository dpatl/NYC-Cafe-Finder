// The home page (task 284): search for a cafe to work from. All state is in
// the address, `/?q=...&page=...&view=map`. From `lg` the results stand beside
// a map (task 335); below it, `view=map` shows the map in the list's place.
import type { Metadata } from "next";
import Link from "next/link";
import { PublicDataProblem } from "@/components/public-data-problem";
import { ResultList } from "@/components/search/result-list";
import { SearchChips } from "@/components/search/search-chips";
import { SearchForm } from "@/components/search/search-form";
import { SearchMap, type SearchMapCafe } from "@/components/search/search-map";
import { SearchNotes } from "@/components/search/search-notes";
import { ShowMore } from "@/components/search/show-more";
import { Button } from "@/components/ui/button";
import { getDataset } from "@/lib/data";
import type { Dataset } from "@/lib/data/types";
import { toPublicDataset } from "@/lib/public/data";
import { homeHref, readHomeParams, type Wish } from "@/lib/search/parse";
import {
  neighborhoodOf,
  type Neighborhood,
  type Place,
} from "@/lib/search/places";
import { MAX_PAGES, searchCafes, type SearchResult } from "@/lib/search/search";
import { goodPlacesToStart } from "@/lib/search/starters";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "NYC Cafe Finder: find a cafe to work from",
  description:
    "Find a New York cafe to work from: search by neighborhood for quiet, outlets, Wi-Fi, laptops and seats.",
};

const EXAMPLES = [
  "quiet cafe with outlets in Williamsburg",
  "laptop friendly cafe with wifi in the East Village",
  "seating and outlets in Brooklyn",
];

/** Completes "No cafe here is confirmed ... yet." */
const CONFIRMED_AS: Readonly<Record<Wish, string>> = {
  quiet: "as quiet",
  outlets: "as having outlets",
  wifi: "as having Wi-Fi",
  laptop: "as laptop friendly",
  seating: "as having plenty of seats",
};

const LINK =
  "inline-flex min-h-11 items-center rounded-sm font-semibold text-primary underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** The dataset, or the message of a data source problem, as on /cafes. */
async function loadDataset(): Promise<Dataset | { problem: string }> {
  try {
    return await getDataset();
  } catch (error) {
    if (error instanceof Error && error.name === "DataSourceError") {
      return { problem: error.message };
    }
    throw error;
  }
}

/**
 * The starters of an empty search. They need each cafe's chain, which is not a
 * public column, so it is added here from the owner's rows.
 */
function starters(dataset: Dataset) {
  const data = toPublicDataset(dataset);
  const chains = new Map(dataset.cafes.map(({ id, chain }) => [id, chain]));
  return goodPlacesToStart({
    ...data,
    cafes: data.cafes.map((cafe) => ({ ...cafe, chain: chains.get(cafe.id) })),
  });
}

/** What the map is told of each listed cafe, and nothing more. */
function mapCafes(results: SearchResult[], places: Place[]): SearchMapCafe[] {
  const asked = places.filter(
    (place): place is Neighborhood => place.kind === "neighborhood",
  );
  return results.map(({ cafe }) => {
    const area = neighborhoodOf(cafe, asked)?.name ?? cafe.borough;
    return {
      id: cafe.id,
      name: cafe.name,
      place: [cafe.address, area].filter(Boolean).join(", "),
      href: `/cafes/${cafe.id}`,
      latitude: cafe.latitude,
      longitude: cafe.longitude,
      workFriendly: cafe.work_friendly === true,
    };
  });
}

/** "6 cafes in Williamsburg". */
function countHeading(total: number, places: Place[]): string {
  const count = `${total.toLocaleString("en-US")} ${total === 1 ? "cafe" : "cafes"}`;
  if (places.length === 0) return count;
  return `${count} in ${places.map(({ name }) => name).join(" or ")}`;
}

interface HomePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const [params, dataset] = await Promise.all([searchParams, loadDataset()]);
  if ("problem" in dataset) {
    return <PublicDataProblem message={dataset.problem} />;
  }

  const { q: typed, page, view } = readHomeParams(params);
  // Nothing past the limit is read, so it is not kept in the box or links.
  const q = typed.slice(0, 200);
  const found = searchCafes(toPublicDataset(dataset), q, page);
  const { parsed, textUsed } = found;
  // No search: a short list of good places, all on one page.
  const results = q === "" ? starters(dataset) : found.results;
  const total = q === "" ? results.length : found.total;
  const shownPage = q === "" ? 1 : found.page;
  const hasMap = results.length > 0;
  // Below `lg` only one of the list and the map is shown.
  const onMap = view === "map";
  const listOnly = onMap && hasMap ? "max-lg:hidden" : undefined;

  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-3xl flex-col gap-6",
        hasMap && "lg:max-w-none",
      )}
    >
      <h1 className="text-2xl">Find a cafe to work from</h1>
      <SearchForm q={q} view={view} />
      {q === "" && (
        <div>
          <p className="text-sm text-muted-foreground">Try a search:</p>
          <ul>
            {EXAMPLES.map((example) => (
              <li key={example}>
                <Link
                  href={homeHref({ q: example, page: 1, view })}
                  className={LINK}
                >
                  {example}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <SearchChips q={q} chips={parsed.chips} textUsed={textUsed} view={view} />
      <SearchNotes parsed={parsed} textUsed={textUsed} />
      {hasMap && (
        <Button asChild variant="outline" className="h-11 self-start lg:hidden">
          <Link
            href={homeHref({
              q,
              page: shownPage,
              view: onMap ? "list" : "map",
            })}
          >
            {onMap ? "List" : "Map"}
          </Link>
        </Button>
      )}
      <div
        className={cn(
          "flex flex-col gap-6",
          hasMap && "lg:grid lg:grid-cols-2 lg:items-start",
        )}
      >
        <div className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h2
              id="results-heading"
              tabIndex={-1}
              className="rounded-sm text-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {q === ""
                ? "Good places to start"
                : countHeading(total, parsed.places)}
            </h2>
            {total > 0 &&
              found.unconfirmed.map((wish) => (
                <p key={wish} className="text-sm text-muted-foreground">
                  No cafe here is confirmed {CONFIRMED_AS[wish]} yet.
                </p>
              ))}
          </div>
          {total === 0 && (
            <div className="flex flex-col items-start gap-2">
              <p>We have no cafes to show for this yet.</p>
              <Link href={homeHref({ q: "", page: 1, view })} className={LINK}>
                Start a new search
              </Link>
            </div>
          )}
          <div className={cn("flex flex-col gap-6", listOnly)}>
            <ResultList
              results={results}
              wishes={parsed.wishes}
              places={parsed.places}
            />
            <ShowMore
              q={q}
              page={shownPage}
              count={results.length}
              total={total}
              moreHref={
                results.length < total && shownPage < MAX_PAGES
                  ? homeHref({ q, page: found.page + 1, view })
                  : null
              }
            />
          </div>
        </div>{" "}
        {hasMap && (
          <div
            className={cn(
              "min-w-0 lg:sticky lg:top-4 lg:block lg:h-[calc(100dvh-2rem)]",
              onMap ? "max-lg:h-[75dvh]" : "max-lg:hidden",
            )}
          >
            <SearchMap
              cafes={mapCafes(results, parsed.places)}
              openOnPhone={onMap}
            />
            {onMap && (
              <noscript>
                <p className="text-sm text-muted-foreground">
                  The map needs scripts. Use “List” to see the cafes.
                </p>
              </noscript>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
