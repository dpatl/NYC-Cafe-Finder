import { CafeFilters } from "@/components/cafes/cafe-filters";
import { CafeTable } from "@/components/cafes/cafe-table";
import { Pagination } from "@/components/cafes/pagination";
import { DataSourceProblem } from "@/components/data-source-problem";
import {
  cafeFilterOptions,
  filterCafes,
  parseCafeQuery,
  type CafeSearchParams,
} from "@/lib/cafes/query";
import { getDataset } from "@/lib/data";
import type { Dataset } from "@/lib/data/types";

// Rendered on each request, never at build time: the list depends on the
// query string, and the data must come from the running server's
// CAFE_DATA_SOURCE, not from whatever was set when the app was built.
export const dynamic = "force-dynamic";

/**
 * The dataset, or the message of a data source problem. The check is on
 * `name`, as in `error.tsx`. Any other failure is not caught.
 */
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

interface CafesPageProps {
  searchParams: Promise<CafeSearchParams>;
}

export default async function CafesPage({ searchParams }: CafesPageProps) {
  const [params, dataset] = await Promise.all([searchParams, loadDataset()]);
  if ("problem" in dataset) {
    return <DataSourceProblem message={dataset.problem} />;
  }

  const query = parseCafeQuery(params);
  const result = filterCafes(dataset, query);
  const options = cafeFilterOptions(dataset);
  const count = `${result.total.toLocaleString("en-US")} of ${dataset.cafes.length.toLocaleString("en-US")} cafes`;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-extrabold tracking-tight">Cafes</h1>
      <CafeFilters
        query={query}
        boroughs={options.boroughs}
        categories={options.categories}
      />
      <p aria-live="polite" className="text-sm font-bold">
        {count}
      </p>
      <CafeTable rows={result.rows} />
      <Pagination
        query={query}
        page={result.page}
        pageCount={result.pageCount}
      />
    </div>
  );
}
