// The footer: what the site is and where its data came from (task 240).
import type { DatasetMeta } from "@/lib/data/types";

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
      <p className="text-xs font-semibold text-muted-foreground">
        data not loaded
      </p>
    );
  }
  return (
    <p className="flex items-center gap-2 text-xs whitespace-nowrap">
      <span className="rounded-sm border border-input px-2 py-0.5 font-semibold uppercase">
        {meta.origin === "supabase" ? "live" : "fixture"}
      </span>{" "}
      <span className="text-muted-foreground">
        loaded{" "}
        <time dateTime={meta.generated_at}>
          {formatLoadTime(meta.generated_at)}
        </time>
      </span>
    </p>
  );
}

/** `meta` is null when the data source failed. */
export function SiteFooter({ meta }: { meta: DatasetMeta | null }) {
  return (
    <footer>
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
        <div className="flex flex-col items-start gap-3 border-t-3 border-double border-foreground py-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div>
            <p className="font-heading text-lg font-medium">NYC Cafe Finder</p>
            <p className="text-sm text-muted-foreground">
              A read-only viewer of the NYC cafe data.
            </p>
          </div>
          <SourceLabel meta={meta} />
        </div>
      </div>
    </footer>
  );
}
