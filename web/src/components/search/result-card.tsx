// Task 282: the rich card for a cafe with evidence or marked work friendly
// (tier 1).

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { Wish } from "@/lib/search/parse";
import type { Place } from "@/lib/search/places";
import type { SearchResult } from "@/lib/search/search";
import { cn } from "@/lib/utils";
import { CafeNameLink, CafePlace } from "./cafe-name-link";
import { VerdictList, WHOLE_LINK, wishesToShow } from "./verdicts";

interface ResultCardProps {
  result: SearchResult;
  wishes: Wish[];
  places: Place[];
}

export function ResultCard({ result, wishes, places }: ResultCardProps) {
  const { cafe, verdicts } = result;

  return (
    <Card className={cn(WHOLE_LINK, "gap-1 p-3")}>
      <h3 className="font-heading text-lg font-medium">
        <CafeNameLink cafe={cafe} />
      </h3>{" "}
      <CafePlace cafe={cafe} places={places} />{" "}
      <VerdictList
        verdicts={verdicts}
        wishes={wishes}
        lead={
          cafe.work_friendly === true && (
            <Badge variant="success">Work friendly</Badge>
          )
        }
      />
      {wishesToShow(verdicts, wishes).length === 0 && (
        <p className="text-sm text-muted-foreground">
          Mentioned by our sources, with no details on working there yet.
        </p>
      )}
    </Card>
  );
}
