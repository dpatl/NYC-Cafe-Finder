// The filter and sort controls of the "Unmatched mentions" list on the
// identity-doubt tab of `/conflicts` (task 165). A plain GET form, so it works
// with no client script: submitting it loads `/conflicts` with the chosen
// `rule`, `source`, `hide` and `sort`, on page 1 (it has no `page` field).
// autocomplete="off" keeps the browser from restoring earlier choices over
// the server-rendered ones after Back, so the controls always match the URL.
// Server component; safe to render anywhere.
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { UnmatchedFacets, UnmatchedSort } from "@/lib/conflicts/unmatched";
import { ruleLabel } from "./wording";

/** The applied list choice; a rule or source not in the facets is null. */
export interface UnmatchedChoice {
  rule: string | null;
  source: string | null;
  hideNoCandidates: boolean;
  sort: UnmatchedSort;
}

// On a phone each field takes its row and each select fills its field, so a
// long option (a rule label with its count) truncates inside the control
// instead of widening the page past the 16px gutter. From `sm` up they size to
// their content as before; max-w-full still keeps them inside the form.
const FIELD = "flex w-full min-w-0 max-w-full flex-col gap-1 sm:w-auto";
const SELECT = "w-full max-w-full sm:w-auto";
const LABEL = "text-xs font-bold";

export function UnmatchedFilters({
  facets,
  choice,
}: {
  facets: UnmatchedFacets;
  choice: UnmatchedChoice;
}) {
  return (
    <form
      method="get"
      action="/conflicts"
      aria-label="Filter unmatched mentions"
      autoComplete="off"
      className="flex flex-wrap items-end gap-4"
    >
      <input type="hidden" name="tab" value="identity_doubt" />
      <div className={FIELD}>
        <label htmlFor="unmatched-rule" className={LABEL}>
          Rule
        </label>
        <NativeSelect
          id="unmatched-rule"
          name="rule"
          autoComplete="off"
          defaultValue={choice.rule ?? ""}
          className={SELECT}
        >
          <option value="">All rules</option>
          {facets.rules.map((facet) => (
            <option key={facet.value} value={facet.value}>
              {`${ruleLabel(facet.value)} (${facet.count.toLocaleString("en-US")})`}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className={FIELD}>
        <label htmlFor="unmatched-source" className={LABEL}>
          Source
        </label>
        <NativeSelect
          id="unmatched-source"
          name="source"
          autoComplete="off"
          defaultValue={choice.source ?? ""}
          className={SELECT}
        >
          <option value="">All sources</option>
          {facets.sources.map((facet) => (
            <option key={facet.value} value={facet.value}>
              {`${facet.value} (${facet.count.toLocaleString("en-US")})`}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className={FIELD}>
        <label htmlFor="unmatched-sort" className={LABEL}>
          Order
        </label>
        <NativeSelect
          id="unmatched-sort"
          name="sort"
          autoComplete="off"
          defaultValue={choice.sort}
          className={SELECT}
        >
          <option value="as_listed">As listed</option>
          <option value="score">Match score, highest first</option>
        </NativeSelect>
      </div>
      <div className="flex h-9 items-center gap-2">
        <input
          type="checkbox"
          id="unmatched-hide"
          name="hide"
          value="no_candidates"
          autoComplete="off"
          defaultChecked={choice.hideNoCandidates}
          className="size-4 accent-primary"
        />
        <label htmlFor="unmatched-hide" className="text-sm">
          Hide mentions with no candidates
        </label>
      </div>
      <Button type="submit" size="sm">
        Apply
      </Button>
    </form>
  );
}
