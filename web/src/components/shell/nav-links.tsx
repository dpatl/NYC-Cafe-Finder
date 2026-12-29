"use client";

// The header's section links, with the current section marked (task 240), on
// the owner's pages only (task 336).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { isOwnerPath } from "@/lib/site";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { href: "/cafes", label: "Cafes" },
  { href: "/conflicts", label: "Conflicts" },
  { href: "/explore", label: "Explore" },
  { href: "/map", label: "Map" },
] as const;

export function NavLinks() {
  // Null when there is no router: that is a public page.
  const path: string | null = usePathname();
  if (!isOwnerPath(path)) return null;
  return (
    <nav aria-label="Main" className="flex items-center gap-2 sm:gap-4">
      {NAV_LINKS.map((link) => {
        // "Cafes" is the owner's list: its cafe pages are under /admin, and
        // /cafes/<id> is for visitors (task 307).
        const under = link.href === "/cafes" ? "/admin/cafes" : link.href;
        const current =
          path === link.href || (path?.startsWith(`${under}/`) ?? false);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={current ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center rounded-sm px-2 text-xs font-semibold tracking-widest uppercase hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              current &&
                "underline decoration-primary decoration-2 underline-offset-8",
            )}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
