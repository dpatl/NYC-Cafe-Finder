// Task 282: the rich card for a cafe with evidence or marked work friendly
// (tier 1).

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { Wish } from "@/lib/search/parse";
import type { SearchResult } from "@/lib/search/search";
import { CafeNameLink, CafePlace } from "./cafe-name-link";
import { VerdictList, wishesToShow } from "./verdicts";

interface ResultCardProps {
  result: SearchResult;
  wishes: Wish[];
}

export function ResultCard({ result, wishes }: ResultCardProps) {
  const { cafe, verdicts } = result;
  const shown = wishesToShow(verdicts, wishes);

  return (
    <Card>
      <CardHeader>
        <h3 className="font-heading text-lg font-medium">
          <CafeNameLink cafe={cafe} />
        </h3>{" "}
        <CafePlace cafe={cafe} />
      </CardHeader>{" "}
      <CardContent className="flex flex-col items-start gap-2">
        {cafe.work_friendly === true && (
          <Badge variant="success">Work friendly</Badge>
        )}{" "}
        <VerdictList verdicts={verdicts} wishes={shown} />
        {shown.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Mentioned by our sources, with no details on working there yet.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
