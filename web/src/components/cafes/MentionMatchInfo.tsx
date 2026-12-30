import { RuleName } from "@/components/conflicts/rule-name";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { matchStatus } from "@/lib/data/derive";
import type { Mention } from "@/lib/data/types";

function Missing({ children }: { children: string }) {
  return <span className="text-muted-foreground">{children}</span>;
}

function StatusBadge({ mention }: { mention: Mention }) {
  const status = matchStatus(mention);
  if (status === "matched") return <Badge variant="success">matched</Badge>;
  if (status === "matched_needs_review") {
    return <Badge variant="warning">matched, needs review</Badge>;
  }
  return <Badge variant="outline">unmatched</Badge>;
}

/** A number the pipeline may have left out, shown as stored. */
function NumberOrMissing({ value, unit }: { value: unknown; unit?: string }) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return <Missing>not recorded</Missing>;
  }
  return unit === undefined ? String(value) : `${value} ${unit}`;
}

/**
 * How one mention was matched to its cafe: the name as the source wrote it,
 * the match status, the score out of 100 (as stored, never rescaled), the
 * rule that decided, and the candidates the matcher weighed.
 */
export function MentionMatchInfo({ mention }: { mention: Mention }) {
  const candidates = mention.match_candidates ?? [];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="font-heading text-lg font-medium">
          {mention.raw_name.trim() === "" ? "(no name)" : mention.raw_name}
        </h3>{" "}
        <StatusBadge mention={mention} />
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <div className="flex gap-2">
          <dt className="text-muted-foreground">Match score </dt>
          <dd className="font-mono">
            {mention.match_score === null ? (
              <Missing>not recorded</Missing>
            ) : (
              `${mention.match_score} / 100`
            )}
          </dd>
        </div>
        <div className="flex min-w-0 gap-2">
          <dt className="shrink-0 text-muted-foreground">Rule </dt>
          <dd className="min-w-0">
            <RuleName rule={mention.match_reasons.rule} />
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-muted-foreground">Mention </dt>
          <dd className="font-mono">#{mention.id}</dd>
        </div>
      </dl>
      {candidates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No candidates were recorded for this match.
        </p>
      ) : (
        <div className="overflow-hidden rounded-md border border-border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Candidate</TableHead>
                <TableHead className="text-right">Name score</TableHead>
                <TableHead className="text-right">Distance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {candidates.map((candidate, index) => (
                <TableRow key={`${candidate.cafe_id}:${index}`}>
                  <TableCell className="font-bold">{candidate.name}</TableCell>
                  <TableCell className="text-right font-mono">
                    <NumberOrMissing value={candidate.name_score} />
                  </TableCell>
                  <TableCell className="text-right font-mono whitespace-nowrap">
                    <NumberOrMissing value={candidate.distance_m} unit="m" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
