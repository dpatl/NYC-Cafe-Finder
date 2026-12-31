// Task 461: what `/` and `/cafes/<id>` share: the map, the search and the list
// (`HomeView`). The page inside gives the home's heading or the cafe's sheet.
// Next keeps a shared layout mounted between its pages, so the map and the
// list survive a visit to a cafe. A data source problem is said here, once.
import type { ReactNode } from "react";
import { HomeView } from "@/components/home/home-view";
import { PublicDataProblem } from "@/components/public-data-problem";
import { getDataset } from "@/lib/data";
import type { Dataset } from "@/lib/data/types";
import { homeCafes } from "@/lib/home/home-cafes";
import { toPublicDataset } from "@/lib/public/data";

export const dynamic = "force-dynamic";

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

export default async function MapLayout({ children }: { children: ReactNode }) {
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
    <HomeView cafes={homeCafes(toPublicDataset(dataset))}>{children}</HomeView>
  );
}
