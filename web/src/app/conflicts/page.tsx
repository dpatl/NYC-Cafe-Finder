import { ConflictCafeList } from "@/components/conflicts/conflict-cafe-list";
import {
  ConflictTabs,
  TAB_PANEL_ID,
  tabId,
} from "@/components/conflicts/conflict-tabs";
import {
  UNMATCHED_ANCHOR,
  pageOf,
  parseConflictsQuery,
  type ConflictsSearchParams,
} from "@/components/conflicts/conflicts-url";
import { HowDecided } from "@/components/conflicts/how-decided";
import { UnmatchedMentions } from "@/components/conflicts/unmatched-mentions";
import { plural } from "@/components/conflicts/wording";
import { DataSourceProblem } from "@/components/data-source-problem";
import { computeConflicts, type ConflictKind } from "@/lib/conflicts";
import {
  filterUnmatched,
  joinUnmatched,
  sortUnmatched,
  unmatchedFacets,
  type Facet,
} from "@/lib/conflicts/unmatched";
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

interface ConflictsPageProps {
  searchParams: Promise<ConflictsSearchParams>;
}

export default async function ConflictsPage({
  searchParams,
}: ConflictsPageProps) {
  const [params, dataset] = await Promise.all([searchParams, loadDataset()]);
  if ("problem" in dataset) {
    return <DataSourceProblem message={dataset.problem} />;
  }

  const query = parseConflictsQuery(params);
  const { byCafe, unmatchedMentions } = computeConflicts(dataset);
  const all = [...byCafe.values()];
  const having = (kind: ConflictKind) =>
    all.filter((cafe) => cafe.kinds.includes(kind));
  // A tab's count and its list are the same array, so they cannot disagree.
  const entries = having(query.tab);
  const counts: Record<ConflictKind, number> = {
    attribute_disagreement: having("attribute_disagreement").length,
    identity_doubt: having("identity_doubt").length,
    newer_contradicts_older: having("newer_contradicts_older").length,
  };
  const cafes = new Map(dataset.cafes.map((cafe) => [cafe.id, cafe]));

  let unmatched = null;
  if (query.tab === "identity_doubt") {
    // Join, count facets over the whole list, filter, sort, then page, so
    // `total` and the pages are those of the filtered list.
    const joined = joinUnmatched(dataset, unmatchedMentions);
    const facets = unmatchedFacets(joined);
    // A rule or source not offered (a stale link) is ignored, never an empty list.
    const offered = (list: readonly Facet[], value: string | null) =>
      value !== null && list.some((facet) => facet.value === value)
        ? value
        : null;
    const choice = {
      rule: offered(facets.rules, query.rule),
      source: offered(facets.sources, query.source),
      hideNoCandidates: query.hideNoCandidates,
      sort: query.sort,
    };
    const listed = sortUnmatched(filterUnmatched(joined, choice), choice.sort);
    const shown = pageOf(listed, query.page);
    unmatched = (
      <UnmatchedMentions
        rows={shown.rows}
        total={listed.length}
        unfilteredTotal={joined.length}
        start={shown.start}
        page={shown.page}
        pageCount={shown.pageCount}
        facets={facets}
        choice={choice}
      />
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-extrabold tracking-tight">Conflicts</h1>
        <ConflictTabs active={query.tab} counts={counts} />
      </div>
      <div
        role="tabpanel"
        id={TAB_PANEL_ID}
        aria-labelledby={tabId(query.tab)}
        className="flex flex-col gap-8"
      >
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 className="text-xl font-extrabold tracking-tight">Cafes</h2>
            <p className="text-sm text-muted-foreground">
              {plural(entries.length, "cafe", "cafes")} with this kind of
              conflict
            </p>
            {unmatched === null || unmatchedMentions.length === 0 ? null : (
              <a
                href={`#${UNMATCHED_ANCHOR}`}
                className="rounded-sm text-sm font-bold underline underline-offset-4 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                Skip to the mentions matched to no cafe
              </a>
            )}
          </div>
          <ConflictCafeList kind={query.tab} entries={entries} cafes={cafes} />
        </section>
        {unmatched}
      </div>
      <HowDecided />
    </div>
  );
}
