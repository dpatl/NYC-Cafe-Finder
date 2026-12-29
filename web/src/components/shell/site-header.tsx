// The masthead: product name between ink rules (task 240), with the section
// links on the owner's pages. Under `sm` they are two centred rows; from `sm`
// up, one row.
import Link from "next/link";
import { NavLinks } from "@/components/shell/nav-links";

export function SiteHeader() {
  return (
    <header>
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
        <div className="border-t-4 border-foreground">
          <div className="flex flex-col items-center gap-1 border-b-3 border-double border-foreground py-3 sm:flex-row sm:justify-between sm:gap-6">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center rounded-sm font-heading text-xl font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              NYC Cafe Finder
            </Link>
            <NavLinks />
          </div>
        </div>
      </div>
    </header>
  );
}
