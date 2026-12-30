import Link from "next/link";
import { MarkBadges } from "@/components/cafes/mark-badges";
import { ShowOnMapLink } from "@/components/cafes/show-on-map-link";
import { ConflictBadges } from "@/components/conflicts/conflict-badges";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { NONE_VALUE, type CafeListRow } from "@/lib/cafes/query";

/** A missing borough or address, in the same words the filters use. */
function TextOrNone({ value }: { value: string | null }) {
  if (value === null) {
    return <span className="text-muted-foreground">{NONE_VALUE}</span>;
  }
  return value;
}

/** One page of the cafe list. `rows` come from `filterCafes`, already sorted. */
export function CafeTable({ rows }: { rows: readonly CafeListRow[] }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Borough</TableHead>
            <TableHead>Address</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Work friendly</TableHead>
            <TableHead>Match exclude</TableHead>
            {/* Task 109 leaves the position open: after the two mark columns
                (Work friendly, Match exclude), so the badge columns sit
                together and the count stays last. */}
            <TableHead>Conflicts</TableHead>
            <TableHead className="text-right">Mentions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={8}
                className="py-8 text-center text-muted-foreground"
              >
                {/* Stays inside the visible width of the scrolling table. */}
                <span className="max-md:sticky max-md:left-3 max-md:block max-md:w-[calc(100vw-4rem)]">
                  No cafes match. Change the search or a filter to see more.
                </span>
              </TableCell>
            </TableRow>
          ) : null}
          {rows.map(({ cafe, mentionCount, conflictKinds }) => (
            <TableRow key={cafe.id}>
              <TableCell className="font-bold">
                <Link
                  href={`/admin/cafes/${cafe.id}`}
                  className="rounded-sm underline underline-offset-4 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {cafe.name}
                </Link>
                {/* Task 201: under the name, not a new column, so phone
                    width gains no horizontal scroll. */}
                <ShowOnMapLink cafe={cafe} className="mt-1 flex w-fit" />
              </TableCell>
              <TableCell className="whitespace-nowrap">
                <TextOrNone value={cafe.borough} />
              </TableCell>
              <TableCell>
                <TextOrNone value={cafe.address} />
              </TableCell>
              <TableCell>
                <MarkBadges cafe={cafe} mark="category" />
              </TableCell>
              <TableCell>
                <MarkBadges cafe={cafe} mark="work_friendly" />
              </TableCell>
              <TableCell>
                <MarkBadges cafe={cafe} mark="match_exclude" />
              </TableCell>
              <TableCell>
                <ConflictBadges kinds={conflictKinds} />
              </TableCell>
              <TableCell className="text-right font-mono">
                {mentionCount}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
