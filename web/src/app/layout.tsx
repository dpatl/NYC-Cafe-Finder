import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { getDataset } from "@/lib/data";
import type { DatasetMeta } from "@/lib/data/types";
import "./globals.css";

// The header shows where the data came from, so the shell is rendered on each
// request like the data pages; the build never reads the data.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "NYC Cafe Finder",
  description: "Read-only viewer for the NYC Cafe Finder data.",
};

const NAV_LINKS = [
  { href: "/cafes", label: "Cafes" },
  { href: "/conflicts", label: "Conflicts" },
  { href: "/explore", label: "Explore" },
  { href: "/map", label: "Map" },
] as const;

/** The loaded dataset's meta, or null when the source failed (pages say why). */
async function loadedMeta(): Promise<DatasetMeta | null> {
  try {
    return (await getDataset()).meta;
  } catch {
    return null;
  }
}

/** "2026-12-09 08:30 UTC": the same text on every server, whatever its zone. */
function formatLoadTime(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return iso;
  return `${new Date(time).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** A small "fixture" or "live" label with the load time, from `dataset.meta`. */
function SourceLabel({ meta }: { meta: DatasetMeta | null }) {
  if (meta === null) {
    return (
      <span className="text-xs font-bold text-muted-foreground">
        data not loaded
      </span>
    );
  }
  return (
    <span className="flex items-center gap-2 text-xs whitespace-nowrap">
      <span className="rounded-md border-2 border-border bg-background px-2 py-0.5 font-bold uppercase">
        {meta.origin === "supabase" ? "live" : "fixture"}
      </span>
      <span className="text-muted-foreground">
        loaded{" "}
        <time dateTime={meta.generated_at}>
          {formatLoadTime(meta.generated_at)}
        </time>
      </span>
    </span>
  );
}

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const meta = await loadedMeta();
  return (
    <html lang="en">
      <body className="min-h-screen bg-background text-foreground antialiased">
        <header className="border-b-2 border-border bg-secondary text-secondary-foreground">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 sm:px-6">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <Link href="/" className="text-xl font-extrabold tracking-tight">
                NYC Cafe Finder
              </Link>
              <SourceLabel meta={meta} />
            </div>
            <nav
              aria-label="Main"
              className="flex flex-wrap items-center gap-1 sm:gap-2"
            >
              {NAV_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="rounded-md border-2 border-transparent px-2 py-1.5 sm:px-3 text-sm font-bold hover:border-border hover:bg-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {link.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-6 py-8">{children}</main>
      </body>
    </html>
  );
}
