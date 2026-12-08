import { Badge } from "@/components/ui/badge";
import type { Cafe } from "@/lib/data/types";

export type CafeMark = "category" | "work_friendly" | "match_exclude";

const ALL_MARKS: readonly CafeMark[] = [
  "category",
  "work_friendly",
  "match_exclude",
];

/** A mark nobody has set yet: dashed and quiet, so sparse marks stand out. */
function NotSet() {
  return (
    <Badge
      variant="outline"
      className="border-dashed border-border/40 bg-transparent font-normal text-muted-foreground"
    >
      not set
    </Badge>
  );
}

function MarkBadge({ cafe, mark }: { cafe: Cafe; mark: CafeMark }) {
  if (mark === "category") {
    if (cafe.category === null) return <NotSet />;
    return <Badge variant="accent">{cafe.category}</Badge>;
  }
  if (mark === "work_friendly") {
    if (cafe.work_friendly === null) return <NotSet />;
    return cafe.work_friendly ? (
      <Badge variant="success">yes</Badge>
    ) : (
      <Badge variant="outline">no</Badge>
    );
  }
  if (cafe.match_exclude === null) return <NotSet />;
  // A reason is shown as stored; an empty one gets no title at all.
  const reason = cafe.match_exclude_reason || undefined;
  return (
    <Badge
      variant="destructive"
      title={reason}
      className={reason === undefined ? undefined : "cursor-help"}
    >
      {cafe.match_exclude}
    </Badge>
  );
}

/**
 * What a cafe is marked as: category, work friendly and match exclude (its
 * reason is the badge's title text). A null mark shows "not set". Pass `mark`
 * to show one of the three, as a table column does; leave it out for all.
 */
export function MarkBadges({ cafe, mark }: { cafe: Cafe; mark?: CafeMark }) {
  if (mark !== undefined) return <MarkBadge cafe={cafe} mark={mark} />;
  return (
    <span className="inline-flex flex-wrap gap-2">
      {ALL_MARKS.map((each) => (
        <MarkBadge key={each} cafe={cafe} mark={each} />
      ))}
    </span>
  );
}
