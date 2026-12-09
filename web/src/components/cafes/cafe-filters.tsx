"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import {
  NONE_VALUE,
  cafeListHref,
  cafeQueryParams,
  hasCafeFilters,
  parseCafeQuery,
  type CafeQuery,
} from "@/lib/cafes/query";

type Field = Exclude<keyof CafeQuery, "q" | "page">;

interface Option {
  value: string;
  label: string;
}

interface CafeFiltersProps {
  /** The query on screen, as parsed from the URL. */
  query: CafeQuery;
  /** Every borough in the data. */
  boroughs: readonly string[];
  /** Every category in the data. */
  categories: readonly string[];
}

const ANY: Option = { value: "", label: "Any" };

/**
 * Menu options for a borough or category: any, each value in the data, then
 * "(none)". A value from the URL that the data does not hold is added, so the
 * menu always shows the filter that is in force.
 */
function valueOptions(values: readonly string[], current: string | null) {
  const all = [...values, NONE_VALUE];
  if (current !== null && !all.includes(current)) all.push(current);
  return [ANY, ...all.map((value) => ({ value, label: value }))];
}

const WORK_FRIENDLY_OPTIONS: Option[] = [
  ANY,
  { value: "yes", label: "Yes" },
  { value: "unset", label: "Not set" },
];

const MATCH_EXCLUDE_OPTIONS: Option[] = [
  ANY,
  { value: "generic_name", label: "generic_name" },
  { value: "not_a_cafe", label: "not_a_cafe" },
  { value: "none", label: "Not set" },
];

const EVIDENCE_OPTIONS: Option[] = [
  ANY,
  { value: "with", label: "With mentions" },
  { value: "without", label: "Without mentions" },
];

// The clearing option says "All cafes", not "Any", so it cannot be mistaken
// for "Any conflict", which is a filter (cafes with at least one conflict).
const CONFLICT_OPTIONS: Option[] = [
  { value: "", label: "All cafes" },
  { value: "any", label: "Any conflict" },
  { value: "attribute_disagreement", label: "Attribute disagreement" },
  { value: "identity_doubt", label: "Identity doubt" },
  { value: "newer_contradicts_older", label: "Newer contradicts older" },
  { value: "none", label: "No conflicts" },
];

const SORT_OPTIONS: Option[] = [
  { value: "mentions", label: "Most mentions" },
  { value: "name", label: "Name" },
];

/**
 * Search, filters and sort for the cafe list. Nothing is kept here: a change
 * goes to the URL, and the server renders the list that URL describes.
 */
export function CafeFilters({ query, boroughs, categories }: CafeFiltersProps) {
  const router = useRouter();
  const id = useId();

  /** Goes to the list with one parameter changed, back on page 1. */
  function go(name: Field | "q", value: string) {
    const next = parseCafeQuery({
      ...cafeQueryParams(query),
      [name]: value,
      page: undefined,
    });
    router.push(cafeListHref(next));
  }

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get("q");
    go("q", typeof text === "string" ? text : "");
  }

  function menu(name: Field, label: string, options: readonly Option[]) {
    return (
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-${name}`} className="text-xs font-bold">
          {label}
        </label>
        <NativeSelect
          id={`${id}-${name}`}
          value={query[name] ?? ""}
          onChange={(event) => go(name, event.target.value)}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
      </div>
    );
  }

  return (
    <section aria-label="Filters" className="flex flex-col gap-4">
      <form
        role="search"
        onSubmit={onSearch}
        className="flex max-w-xl items-end gap-2"
      >
        <div className="flex flex-1 flex-col gap-1">
          <label htmlFor={`${id}-q`} className="text-xs font-bold">
            Search
          </label>
          {/* Keyed by the query, so the box follows the URL after navigation. */}
          <Input
            key={query.q}
            id={`${id}-q`}
            type="search"
            name="q"
            defaultValue={query.q}
            placeholder="Name or address"
          />
        </div>
        <Button type="submit">Search</Button>
      </form>
      <div className="grid grid-cols-2 items-end gap-4 md:grid-cols-3 lg:grid-cols-8">
        {menu("borough", "Borough", valueOptions(boroughs, query.borough))}
        {menu("category", "Category", valueOptions(categories, query.category))}
        {menu("work_friendly", "Work friendly", WORK_FRIENDLY_OPTIONS)}
        {menu("match_exclude", "Match exclude", MATCH_EXCLUDE_OPTIONS)}
        {menu("evidence", "Evidence", EVIDENCE_OPTIONS)}
        {menu("conflict", "Conflicts", CONFLICT_OPTIONS)}
        {menu("sort", "Sort", SORT_OPTIONS)}
        {hasCafeFilters(query) ? (
          <Button variant="outline" asChild>
            <Link
              href={cafeListHref({ ...parseCafeQuery({}), sort: query.sort })}
            >
              Clear filters
            </Link>
          </Button>
        ) : null}
      </div>
    </section>
  );
}
