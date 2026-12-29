// Task 284: the search box of the home page. A plain GET form to "/", so it
// works without scripts and the search is in the address.

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { HomeParams } from "@/lib/search/parse";

export function SearchForm({
  q,
  view,
}: {
  q: string;
  view?: HomeParams["view"];
}) {
  return (
    <form action="/" method="get" role="search" className="flex flex-col gap-2">
      <label htmlFor="q" className="text-sm font-semibold">
        What do you need, and where?
      </label>
      {view === "map" && <input type="hidden" name="view" value={view} />}
      <div className="flex gap-2">
        {/* The key replaces the box when a link changes the search, so it
            never keeps text typed for the search before. */}
        <Input
          key={q}
          id="q"
          type="search"
          name="q"
          maxLength={200}
          defaultValue={q}
          className="h-11 flex-1 text-base"
        />
        <Button type="submit" className="h-11">
          Search
        </Button>
      </div>
    </form>
  );
}
