import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cafeListHref, type CafeQuery } from "@/lib/cafes/query";

interface PaginationProps {
  /** The query on screen; its filters and sort are kept by every link. */
  query: CafeQuery;
  /** The page shown (already clamped by `filterCafes`). */
  page: number;
  pageCount: number;
}

function PageLink({
  query,
  page,
  enabled,
  children,
}: {
  query: CafeQuery;
  page: number;
  enabled: boolean;
  children: string;
}) {
  if (!enabled) {
    return (
      <Button variant="outline" size="sm" disabled>
        {children}
      </Button>
    );
  }
  return (
    <Button variant="outline" size="sm" asChild>
      <Link href={cafeListHref({ ...query, page })}>{children}</Link>
    </Button>
  );
}

/** Previous and next links for the cafe list. Nothing when there is one page. */
export function Pagination({ query, page, pageCount }: PaginationProps) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center gap-4">
      <PageLink query={query} page={page - 1} enabled={page > 1}>
        Previous
      </PageLink>
      <span className="text-sm font-bold">
        Page {page} of {pageCount}
      </span>
      <PageLink query={query} page={page + 1} enabled={page < pageCount}>
        Next
      </PageLink>
    </nav>
  );
}
