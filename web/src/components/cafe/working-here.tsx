// Task 311: what the public cafe page says about working there: the known
// facts as badges, then one line for the subjects nothing is known about.
// Verdicts only: no quotes, sources or counts.

import { LOOK } from "@/components/search/verdicts";
import { Badge } from "@/components/ui/badge";
import type { PublicCafePage } from "@/lib/public/cafe-page";

/** "noise or seating", "Wi-Fi, noise or seating". */
function either(subjects: string[]): string {
  const rest = subjects.slice(0, -1).join(", ");
  const last = subjects.at(-1) ?? "";
  return rest === "" ? last : `${rest} or ${last}`;
}

export function WorkingHere({
  facts,
  noInfoOn,
}: Pick<PublicCafePage, "facts" | "noInfoOn">) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl">Working here</h2>
      {facts.length === 0 ? (
        <p className="text-muted-foreground">
          We have no details on working here yet.
        </p>
      ) : (
        <>
          <ul className="flex flex-wrap items-center gap-2">
            {facts.map(({ subject, label, tone }) => (
              <li key={`${subject} ${label}`}>
                <Badge variant={tone === "varies" ? "outline" : LOOK[tone]}>
                  {label}
                </Badge>{" "}
              </li>
            ))}
          </ul>
          {noInfoOn.length > 0 && (
            <p className="text-sm text-muted-foreground">
              No info yet on {either(noInfoOn)}.
            </p>
          )}
        </>
      )}
    </section>
  );
}
