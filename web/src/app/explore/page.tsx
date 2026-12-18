import {
  BreakdownChart,
  type ChartBar,
} from "@/components/explore/breakdown-chart";
import {
  BreakdownControls,
  type DimensionChoice,
} from "@/components/explore/breakdown-controls";
import { BucketRows, type BucketPage } from "@/components/explore/bucket-rows";
import {
  ROWS_ANCHOR,
  firstParam,
  isPlaceholder,
  parsePage,
  rowsHref,
  rowsPageSize,
  type ExploreQuery,
} from "@/components/explore/explore-url";
import { Card, CardContent } from "@/components/ui/card";
import { DataSourceProblem } from "@/components/data-source-problem";
import { dimensionsFor } from "@/lib/breakdown/dimensions";
import {
  breakdown,
  parseBreakdownQuery,
  rowsBehind,
  type BreakdownSearchParams,
  type Bucket,
} from "@/lib/breakdown/engine";
import { cafeListRows } from "@/lib/cafes/query";
import { getDataset } from "@/lib/data";
import type { Dataset } from "@/lib/data/types";

// Rendered on each request, never at build time, as `/cafes` is: the page
// depends on the query string and on the running server's CAFE_DATA_SOURCE.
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

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Bar order: real values first, in the engine's order (largest first, ties
 * by value), then the placeholder buckets `(none)` and `(unmatched)`, which
 * are also drawn dashed. On real data a placeholder is often the largest
 * bucket; leading with it would make the first bar "nothing".
 */
function orderBars(query: ExploreQuery, buckets: readonly Bucket[]): Bucket[] {
  const placeholder = (bucket: Bucket) =>
    isPlaceholder(query, query.groupBy, bucket.value);
  return [
    ...buckets.filter((bucket) => !placeholder(bucket)),
    ...buckets.filter(placeholder),
  ];
}

/**
 * The filter of each dimension of the row set. A filter offers every value
 * its dimension takes over the WHOLE row set, whatever the other filters
 * are, so a second value can always be added: real values by name, then the
 * placeholders. A value that is in the URL but not in the data is offered
 * too (last), so it can be seen and unticked.
 */
function dimensionChoices(
  dataset: Dataset,
  query: ExploreQuery,
): DimensionChoice[] {
  return dimensionsFor(query.rowSet).map(({ key, label }) => {
    const values = breakdown(dataset, { rowSet: query.rowSet, groupBy: key })
      .buckets.map((bucket) => bucket.value)
      .sort(byText);
    const real = values.filter((value) => !isPlaceholder(query, key, value));
    const placeholders = values.filter((value) =>
      isPlaceholder(query, key, value),
    );
    const stray = (query.filters[key] ?? []).filter(
      (value, index, all) =>
        !values.includes(value) && all.indexOf(value) === index,
    );
    return { key, label, values: [...real, ...placeholders, ...stray] };
  });
}

/** One page of the rows behind `value`, with the paging that goes with it. */
function bucketPage(
  dataset: Dataset,
  query: ExploreQuery,
  value: string,
  wantedPage: number,
  pageSize: number,
) {
  const slice = <Row,>(rows: readonly Row[]) => {
    const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
    // A page past the end shows the last page, as the cafe list does.
    const page = Math.min(wantedPage, pageCount);
    const start = (page - 1) * pageSize;
    return {
      total: rows.length,
      page,
      pageCount,
      start,
      rows: rows.slice(start, start + pageSize),
    };
  };
  if (query.rowSet === "cafes") {
    const cafes = rowsBehind(dataset, { ...query, rowSet: "cafes" }, value);
    const { rows, ...paging } = slice(cafeListRows(dataset, cafes));
    const shown: BucketPage = { rowSet: "cafes", rows };
    return { ...paging, shown };
  }
  const { rows, ...paging } = slice(
    rowsBehind(dataset, { ...query, rowSet: "mentions" }, value),
  );
  const shown: BucketPage = {
    rowSet: "mentions",
    rows,
    attribute: query.groupBy === "attribute" ? value : null,
  };
  return { ...paging, shown };
}

interface ExplorePageProps {
  searchParams: Promise<BreakdownSearchParams>;
}

export default async function ExplorePage({ searchParams }: ExplorePageProps) {
  const [params, dataset] = await Promise.all([searchParams, loadDataset()]);
  if ("problem" in dataset) {
    return <DataSourceProblem message={dataset.problem} />;
  }

  const query = parseBreakdownQuery(params);
  const result = breakdown(dataset, query);
  const dimensions = dimensionChoices(dataset, query);
  const groupLabel =
    dimensions.find((dimension) => dimension.key === query.groupBy)?.label ??
    query.groupBy;
  const noun = query.rowSet === "cafes" ? "cafes" : "mentions";

  // A `bar` that is not a bucket of this chart (a typo, a value of another
  // grouping, a bucket the filters emptied) lists no rows: the page says the
  // bar is not in the chart and keeps the chart, so another can be chosen.
  const bar = firstParam(params, "bar");
  const chosen = result.buckets.find((bucket) => bucket.value === bar);
  const rows =
    chosen === undefined
      ? null
      : bucketPage(
          dataset,
          query,
          chosen.value,
          parsePage(firstParam(params, "page")),
          // Read on each request. Set only by the browser tests (README).
          rowsPageSize(process.env.EXPLORE_ROWS_PAGE_SIZE),
        );

  const bars: ChartBar[] = orderBars(query, result.buckets).map((bucket) => ({
    value: bucket.value,
    count: bucket.count,
    href: rowsHref(query, bucket.value),
    placeholder: isPlaceholder(query, query.groupBy, bucket.value),
    selected: bucket.value === chosen?.value,
  }));

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-extrabold tracking-tight">Explore</h1>
      <BreakdownControls
        query={query}
        bar={bar}
        dimensions={dimensions}
        counts={{
          cafes: dataset.cafes.length,
          mentions: dataset.mentions.length,
        }}
      />
      {result.totalRows === 0 ? (
        <p className="rounded-lg border-2 border-dashed border-border p-6 text-center font-bold">
          No rows match these filters
        </p>
      ) : (
        <>
          <Card>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <h2 className="text-xl font-extrabold tracking-tight">
                  {`${noun === "cafes" ? "Cafes" : "Mentions"} by ${groupLabel.toLowerCase()}`}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {`${result.totalRows.toLocaleString("en-US")} ${noun} in ${bars.length.toLocaleString("en-US")} ${bars.length === 1 ? "bar" : "bars"}.`}
                  {query.groupBy === "attribute"
                    ? " A mention is counted under each attribute it has, so the bars add up to more."
                    : ""}
                </p>
                {rows !== null && chosen !== undefined ? (
                  // Not a heading: the rows have their own, further down. A
                  // plain in-page link, so it scrolls every time it is used.
                  <p className="text-sm font-bold">
                    <a
                      href={`#${ROWS_ANCHOR}`}
                      className="rounded-sm whitespace-pre-wrap underline underline-offset-4 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {`${chosen.value}: ${rows.total.toLocaleString("en-US")} ${rows.total === 1 ? "row" : "rows"} below`}
                    </a>
                  </p>
                ) : null}
              </div>
              <BreakdownChart bars={bars} />
            </CardContent>
          </Card>
          {rows !== null && chosen !== undefined ? (
            <BucketRows
              value={chosen.value}
              total={rows.total}
              page={rows.page}
              pageCount={rows.pageCount}
              start={rows.start}
              shown={rows.shown}
              pageHref={(page) => rowsHref(query, chosen.value, page)}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              {bar === null
                ? "Choose a bar to list the rows behind it."
                : `The address names a bar, "${bar}", that is not in this chart. Choose a bar to list the rows behind it.`}
            </p>
          )}
        </>
      )}
    </div>
  );
}
