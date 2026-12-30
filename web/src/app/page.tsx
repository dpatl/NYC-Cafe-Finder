// The home page (task 452): a map that fills the window, a search bar on it and
// the list of cafes in a sheet. The search and the chips are in the address,
// `/?q=...&with=...`, which the view reads (task 455); other parameters, such as
// the old `page` and `view`, are ignored.
import type { Metadata } from "next";
import { HomeView } from "@/components/home/home-view";
import { PublicDataProblem } from "@/components/public-data-problem";
import { getDataset } from "@/lib/data";
import type { Dataset } from "@/lib/data/types";
import { homeCafes } from "@/lib/home/home-cafes";
import { toPublicDataset } from "@/lib/public/data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "NYC Cafe Finder: find a cafe to work from",
  description:
    "Find a New York cafe to work from: search by neighborhood for quiet, outlets, Wi-Fi, laptops and seats.",
};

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

export default async function HomePage() {
  const dataset = await loadDataset();
  if ("problem" in dataset) {
    return (
      <div className="p-4">
        <PublicDataProblem message={dataset.problem} />
      </div>
    );
  }

  // The view reads the search from the address, also on the server.
  return (
    <>
      <h1 className="sr-only">Find a cafe to work from</h1>
      <HomeView selectedId={null} cafes={homeCafes(toPublicDataset(dataset))} />
    </>
  );
}
