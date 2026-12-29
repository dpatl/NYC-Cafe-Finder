import Link from "next/link";
import type { ConflictKind } from "@/lib/conflicts";
import { cn } from "@/lib/utils";
import { conflictsHref } from "./conflicts-url";
import { CONFLICT_KINDS, KIND_LABELS } from "./wording";

export const TAB_PANEL_ID = "conflicts-tabpanel";

export function tabId(kind: ConflictKind): string {
  return `conflicts-tab-${kind}`;
}

/**
 * The three kinds as tabs, each with the number of cafes that have it. A tab
 * is a link: the open tab is in the URL, so paging links and reloads keep it.
 * Styled like the `Tabs` primitive, which keeps its state in the browser
 * instead.
 */
export function ConflictTabs({
  active,
  counts,
}: {
  active: ConflictKind;
  counts: Record<ConflictKind, number>;
}) {
  return (
    <div
      role="tablist"
      aria-label="Kinds of conflict"
      className="inline-flex w-fit flex-wrap items-center gap-1 rounded-lg border border-border bg-muted p-1 text-muted-foreground"
    >
      {CONFLICT_KINDS.map((kind) => {
        const selected = kind === active;
        const label = KIND_LABELS[kind];
        return (
          <Link
            key={kind}
            id={tabId(kind)}
            role="tab"
            aria-selected={selected}
            aria-controls={selected ? TAB_PANEL_ID : undefined}
            href={conflictsHref(kind)}
            className={cn(
              "inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-bold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-muted",
              selected && "bg-primary text-primary-foreground",
            )}
          >
            {label.charAt(0).toUpperCase() + label.slice(1)}{" "}
            <span className="font-mono">
              {counts[kind].toLocaleString("en-US")}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
