// Task 284: Previous and Next for the results, keeping the search. A link that
// would lead nowhere is not there.

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { homeHref } from "@/lib/search/parse";

interface SearchPagesProps {
  q: string;
  /** The page shown, already clamped by `searchCafes`. */
  page: number;
  pageCount: number;
}

function PageLink({
  q,
  page,
  children,
}: {
  q: string;
  page: number;
  children: string;
}) {
  return (
    <Button variant="outline" className="h-11" asChild>
      <Link href={homeHref({ q, page })}>{children}</Link>
    </Button>
  );
}

export function SearchPages({ q, page, pageCount }: SearchPagesProps) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center gap-4">
      {page > 1 && (
        <PageLink q={q} page={page - 1}>
          Previous
        </PageLink>
      )}
      <span className="text-sm font-semibold">
        Page {page} of {pageCount}
      </span>
      {page < pageCount && (
        <PageLink q={q} page={page + 1}>
          Next
        </PageLink>
      )}
    </nav>
  );
}
