import { Badge } from "@/components/ui/badge";
import type { ConflictKind } from "@/lib/conflicts";
import { CONFLICT_KINDS, KIND_LABELS } from "./wording";

/**
 * One badge per kind of conflict a cafe has, in a fixed order. A cafe with
 * none gets the word "none" in quiet text and no badge.
 */
export function ConflictBadges({ kinds }: { kinds: readonly ConflictKind[] }) {
  if (kinds.length === 0) {
    return <span className="text-muted-foreground">none</span>;
  }
  return (
    <span className="inline-flex flex-wrap gap-1">
      {CONFLICT_KINDS.filter((kind) => kinds.includes(kind)).map((kind) => (
        <Badge key={kind} variant="warning">
          {KIND_LABELS[kind]}
        </Badge>
      ))}
    </span>
  );
}
