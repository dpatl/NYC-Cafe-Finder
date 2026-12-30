// The home page (task 452): a map that fills the window, a search bar on it and
// the list of cafes in a sheet. The search is in the address, `/?q=...`; other
// parameters, such as the old `page` and `view`, are ignored.
import type { Metadata } from "next";
import { HomeView } from "@/components/home/home-view";
import { PublicDataProblem } from "@/components/public-data-problem";
import { getDataset } from "@/lib/data";
import type { Dataset } from "@/lib/data/types";
import { homeCafes } from "@/lib/home/home-cafes";
import { inOpeningArea } from "@/lib/home/opening";
import { toPublicDataset, type PublicDataset } from "@/lib/public/data";
import { readHomeParams } from "@/lib/search/parse";
import { findCafes } from "@/lib/search/search";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "NYC Cafe Finder: find a cafe to work from",
  description:
    "Find a New York cafe to work from: search by neighborhood for quiet, outlets, Wi-Fi, laptops and seats.",
};

/** The most rows drawn; the count is still of all of them. */
const MAX_ROWS = 100;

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

/** What the view is given: the pins, the first rows and what was understood. */
function homeContent(data: PublicDataset, q: string) {
  const cafes = homeCafes(data);
  const found = findCafes(data, q);
  const byId = new Map(cafes.map((cafe) => [cafe.id, cafe]));
  // No search: every cafe is a pin, and the list is the opening area.
  const matches =
    q === "" ? cafes : found.ranked.map(({ cafe }) => byId.get(cafe.id)!);
  const listed = q === "" ? cafes.filter(inOpeningArea) : matches;
  const pins = matches.flatMap(
    ({ id, name, latitude, longitude, workFriendly }) =>
      latitude !== null &&
      longitude !== null &&
      Math.abs(latitude) <= 90 &&
      Math.abs(longitude) <= 180
        ? [{ id, name, latitude, longitude, workFriendly: !!workFriendly }]
        : [],
  );
  return {
    pins,
    rows: listed
      .slice(0, MAX_ROWS)
      .map(({ id, name, area, summary, wishes }) => ({
        id,
        name,
        area,
        summary,
        wishes,
      })),
    total: listed.length,
    // Only a search that names a place or a cafe moves the map.
    fit: found.parsed.places.length > 0 || found.textUsed,
    parsed: found.parsed,
    textUsed: found.textUsed,
    unconfirmed: found.ranked.length > 0 ? found.unconfirmed : [],
  };
}

interface HomePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const [params, dataset] = await Promise.all([searchParams, loadDataset()]);
  if ("problem" in dataset) {
    return (
      <div className="p-4">
        <PublicDataProblem message={dataset.problem} />
      </div>
    );
  }

  // Nothing past the limit is read, so it is not kept in the box.
  const q = readHomeParams(params).q.slice(0, 200);
  return (
    <>
      <h1 className="sr-only">Find a cafe to work from</h1>
      <HomeView
        q={q}
        selectedId={null}
        {...homeContent(toPublicDataset(dataset), q)}
      />
    </>
  );
}
