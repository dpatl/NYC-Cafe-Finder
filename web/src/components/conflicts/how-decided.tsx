import { Fragment } from "react";
import { Card, CardContent } from "@/components/ui/card";
import {
  CLOSE_CANDIDATE_GAP,
  COMPARABLE_ATTRIBUTES,
  LOW_MATCH_SCORE,
  SOURCE_CONFLICT_RULES,
} from "@/lib/conflicts";

function Chips({ values }: { values: readonly string[] }) {
  return (
    <span className="inline-flex flex-wrap gap-1 align-middle">
      {values.map((value) => (
        <Fragment key={value}>
          <span className="rounded-sm border-2 border-border bg-background px-2 py-0.5 font-mono text-xs font-bold">
            {value}
          </span>{" "}
        </Fragment>
      ))}
    </span>
  );
}

function Rule({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-sm font-extrabold">{name} </dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

/**
 * The note under the tabs that says what counts as a conflict. Every list and
 * number in it is read from `src/lib/conflicts/config.ts`, so it cannot drift
 * from the rules: change a constant there and this text changes with it.
 */
export function HowDecided() {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl font-extrabold tracking-tight">
        How conflicts are decided
      </h2>
      <Card className="max-w-4xl">
        <CardContent>
          <dl className="flex flex-col gap-4">
            <Rule name="Attribute disagreement">
              Two mentions matched to the same cafe give different values for
              the same attribute. Only these attributes are compared:{" "}
              <Chips values={COMPARABLE_ATTRIBUTES} /> Values are compared as
              written, ignoring capitals and outer spaces. Any other attribute
              is free text and is never compared.
            </Rule>
            <Rule name="Newer contradicts older">
              A disagreement in which one value has a more recent source than
              every other dated value. When the latest dates are tied or
              missing, nothing is marked as newer.
            </Rule>
            <Rule name="Identity doubt">
              A mention has a match score under {LOW_MATCH_SCORE} (scores run
              from 0 to 100) or no score; or its best two candidates are within{" "}
              {CLOSE_CANDIDATE_GAP} name-score points of each other; or it was
              matched by a rule that means sources disagree on the place:{" "}
              <Chips values={SOURCE_CONFLICT_RULES} /> A cafe is also in doubt
              when a pending source match review names it.
            </Rule>
          </dl>
          <p className="mt-4 text-sm text-muted-foreground">
            The viewer only flags these cases. It never decides which side is
            right.
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
