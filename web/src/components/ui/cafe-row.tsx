// Task 413: one cafe in the list of redesign v2, a card that is one link. It
// shows the parts it is given and leaves no gap for those it is not.
import Link from "next/link";
import { FactIcons, knownFacts } from "@/components/ui/fact-icon";
import { RowThumbnail } from "@/components/ui/row-thumbnail";
import { isScore, Score } from "@/components/ui/score";
import { cn } from "@/lib/utils";

export function CafeRow({
  name,
  href,
  area,
  summary,
  facts = [],
  score = null,
  thumbnail,
  selected = false,
  replace,
}: {
  name: string;
  href: string;
  area?: string | null;
  summary?: string | null;
  facts?: readonly ("wifi" | "outlets" | "quiet")[];
  score?: number | null;
  /** The address of the picture. */
  thumbnail?: string | null;
  selected?: boolean;
  /** The link takes this history entry instead of adding one (task 464). */
  replace?: boolean;
}) {
  return (
    <div data-slot="cafe-row" className="rounded-xl bg-card">
      <Link
        href={href}
        replace={replace}
        // The cafe opens over the map (task 461): nothing moves.
        scroll={false}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "flex min-h-21 items-center gap-3 rounded-xl py-2.5 pr-3 pl-4 wide:py-2 transition-colors outline-none hover:bg-muted focus-visible:ring-ring",
          // Selected has a ring already, so focus makes it thicker.
          selected
            ? "ring-2 ring-ring focus-visible:ring-4"
            : "focus-visible:ring-2",
        )}
      >
        <span className="block min-w-0 flex-1 wrap-anywhere">
          <span className="block text-md leading-[1.3] font-semibold tracking-[-0.01em] text-card-foreground">
            {name}
          </span>{" "}
          {area?.trim() && (
            <>
              <span className="block text-sm text-muted-foreground">
                {area}
              </span>{" "}
            </>
          )}
          {summary?.trim() && (
            <>
              <span className="mt-0.5 block truncate text-[14px] leading-[1.35] text-card-foreground">
                {summary}
              </span>{" "}
            </>
          )}
          {knownFacts(facts).length > 0 && (
            <FactIcons facts={facts} className="mt-1.5" />
          )}
        </span>{" "}
        {isScore(score) && (
          <span className="shrink-0 self-start">
            <Score value={score} />
          </span>
        )}{" "}
        {thumbnail?.trim() && <RowThumbnail src={thumbnail} />}
      </Link>
    </div>
  );
}
