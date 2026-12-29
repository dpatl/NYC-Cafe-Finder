// Task 282: the filters read from a search, each a link to the search without
// it. A server component: removing a chip is a plain page change.

import { XIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  homeHref,
  withoutChip,
  type Chip,
  type HomeParams,
} from "@/lib/search/parse";
import { cn } from "@/lib/utils";

interface SearchChipsProps {
  q: string;
  chips: Chip[];
  /** The name words narrowed the results; without it they have no chip. */
  textUsed: boolean;
  view?: HomeParams["view"];
}

export function SearchChips({ q, chips, textUsed, view }: SearchChipsProps) {
  const shown = chips.filter((chip) => chip.kind !== "text" || textUsed);
  if (shown.length === 0) return null;

  return (
    <ul aria-label="Your filters" className="flex flex-wrap gap-2">
      {shown.map((chip) => (
        <li key={`${chip.kind} ${chip.key}`} className="max-w-full">
          <Button
            asChild
            variant="outline"
            className={cn(
              "h-auto min-h-11 max-w-full shrink text-left wrap-anywhere whitespace-normal",
              // These two are read but do not change the results yet.
              (chip.kind === "near" || chip.kind === "open") &&
                "border-dashed bg-muted text-muted-foreground",
            )}
          >
            <Link
              href={homeHref({ q: withoutChip(q, chip), page: 1, view })}
              aria-label={`Remove ${chip.label}`}
            >
              {chip.label}
              <XIcon aria-hidden="true" />
            </Link>
          </Button>{" "}
        </li>
      ))}
    </ul>
  );
}
