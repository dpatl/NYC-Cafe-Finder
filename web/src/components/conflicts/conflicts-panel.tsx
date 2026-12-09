import {
  Missing,
  PublishedDate,
  SourceLink,
} from "@/components/cafes/EvidenceList";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { attributeLabel } from "@/lib/cafes/detail";
import type {
  AttributeDisagreement,
  CafeConflicts,
  NewerOlder,
} from "@/lib/conflicts";
import type { EvidenceRow } from "@/lib/data/derive";
import type { MatchReview, Mention } from "@/lib/data/types";
import {
  closeCandidates,
  mentionName,
  pendingReviewsText,
  reasonText,
} from "./wording";

/**
 * How many pending reviews are listed. One live cafe has 3,529 of them; the
 * full count is always shown, and the list stops here with a line saying so.
 */
export const REVIEW_LIST_LIMIT = 20;

function isBlank(text: string | null): text is null {
  return text === null || text.trim() === "";
}

/** One quote behind a value: the quote, where it came from, and a link. */
function SideEvidence({ row }: { row: EvidenceRow }) {
  const author = isBlank(row.creator_name)
    ? row.account_handle
    : row.creator_name;
  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
      {isBlank(row.quote) ? (
        <p className="text-sm">
          <Missing>no quote recorded</Missing>
        </p>
      ) : (
        <blockquote className="border-l-4 border-border/40 pl-3 text-base">
          {row.quote}
        </blockquote>
      )}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        {isBlank(row.source_type) ? (
          <Missing>source not in the data</Missing>
        ) : (
          <span className="font-bold">{row.source_type}</span>
        )}{" "}
        {isBlank(author) ? (
          <Missing>no creator or account</Missing>
        ) : (
          <span>{author}</span>
        )}{" "}
        <PublishedDate value={row.published_at} />{" "}
        <SourceLink url={row.document_url} />
      </p>
    </li>
  );
}

type Age = "newer" | "older" | "undated";

/**
 * One distinct value with every quote behind it. `age` is set only when the
 * rules found a newer/older result for the attribute.
 *
 * Reading chosen for task 109: beside a newer value, a value none of whose
 * sources has a date is shown but marked "Undated", not "Older". An undated
 * source could be from any time, so calling it older would be a guess (the
 * same reason the rules give no result for one dated and one undated value).
 */
function Side({
  side,
  age,
  date,
}: {
  side: AttributeDisagreement["sides"][number];
  age: Age | null;
  date: string | null;
}) {
  return (
    <div
      data-testid="conflict-side"
      className="flex flex-col gap-3 rounded-md border-2 border-border bg-background p-4"
    >
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        {age === "newer" ? <Badge variant="accent">Newer</Badge> : null}
        {age === "older" ? <Badge variant="outline">Older</Badge> : null}
        {age === "undated" ? (
          <Badge
            variant="outline"
            className="border-dashed border-border/40 bg-transparent font-normal text-muted-foreground"
          >
            Undated
          </Badge>
        ) : null}{" "}
        <span className="rounded-sm border-2 border-border bg-card px-2 py-0.5 font-mono text-xs font-bold">
          {side.value}
        </span>{" "}
        {age === "newer" || age === "older" ? (
          <span className="text-muted-foreground">
            latest source <PublishedDate value={date} />
          </span>
        ) : null}
      </p>
      <ul className="flex flex-col divide-y divide-border/20">
        {side.evidence.map((row) => (
          <SideEvidence key={row.mention_id} row={row} />
        ))}
      </ul>
    </div>
  );
}

/** One attribute the cafe's mentions disagree on, its values side by side. */
function Disagreement({
  disagreement,
  dated,
}: {
  disagreement: AttributeDisagreement;
  dated: NewerOlder | undefined;
}) {
  // With a newer/older result the newer value comes first; the rest keep the
  // order they were first said in.
  const sides =
    dated === undefined
      ? disagreement.sides
      : [...disagreement.sides].sort(
          (a, b) =>
            Number(b.value === dated.newer.value) -
            Number(a.value === dated.newer.value),
        );
  function ageOf(value: string): { age: Age | null; date: string | null } {
    if (dated === undefined) return { age: null, date: null };
    if (value === dated.newer.value) {
      return { age: "newer", date: dated.newer.date };
    }
    const date = dated.older.find((each) => each.value === value)?.date ?? null;
    return { age: date === null ? "undated" : "older", date };
  }
  return (
    <Card data-testid="conflict-disagreement" className="border-warning">
      <CardHeader>
        <h3 className="text-lg leading-none font-extrabold">
          {attributeLabel(disagreement.attribute)}
        </h3>
        <p className="text-sm text-muted-foreground">
          {dated === undefined
            ? `Sources give ${disagreement.sides.length} different values. No single value is the most recent: the dates are tied or missing.`
            : `Sources give ${disagreement.sides.length} different values. The most recent one is first.`}
        </p>
      </CardHeader>
      <CardContent>
        <div
          className={
            sides.length > 2
              ? "grid gap-4 md:grid-cols-2 lg:grid-cols-3"
              : "grid gap-4 md:grid-cols-2"
          }
        >
          {sides.map((side) => (
            <Side key={side.value} side={side} {...ageOf(side.value)} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/** A candidate's name with its name score, as stored. */
function candidateText(candidates: ReturnType<typeof closeCandidates>) {
  return candidates
    .map((candidate) => `${candidate.name} (${candidate.name_score})`)
    .join(", ");
}

function ReviewItem({ review }: { review: MatchReview }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
      <span className="font-bold">{review.source}</span>{" "}
      <span className="font-mono">{review.source_id}</span>{" "}
      <span className="font-mono text-muted-foreground">
        review #{review.id}
      </span>{" "}
      <span>score {`${review.score} / 100`}</span>{" "}
      <span className="font-mono text-muted-foreground">
        {review.reasons.rule}
      </span>
    </li>
  );
}

/** Why the cafe's identity is in doubt: each reason, with what is behind it. */
function IdentityDoubt({
  identity,
  mentions,
}: {
  identity: CafeConflicts["identity"];
  mentions: readonly Mention[];
}) {
  const byId = new Map(mentions.map((mention) => [mention.id, mention]));
  const reviews = identity.reviews;
  return (
    <Card className="border-warning">
      <CardHeader>
        <h3 className="text-lg leading-none font-extrabold">Identity doubt</h3>
        <p className="text-sm text-muted-foreground">
          Why it is uncertain that these sources are about this cafe
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {identity.mentions.length === 0 ? null : (
          <ul className="flex flex-col gap-4">
            {identity.mentions.map((doubt) => {
              const mention = byId.get(doubt.mention_id);
              if (mention === undefined) return null;
              return (
                <li key={doubt.mention_id} className="flex flex-col gap-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                    <span className="font-extrabold">
                      {mentionName(mention)}
                    </span>{" "}
                    <span className="font-mono text-muted-foreground">
                      mention #{mention.id}
                    </span>
                  </p>
                  <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
                    {doubt.reasons.map((reason) => (
                      <li key={reason}>
                        {reasonText(reason, mention)}
                        {reason === "close_candidates" ? (
                          <span className="text-muted-foreground">
                            {`: ${candidateText(closeCandidates(mention))}`}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
        {reviews.length === 0 ? null : (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-extrabold">
              {pendingReviewsText(reviews.length)}
            </p>
            <p className="text-sm text-muted-foreground">
              Place records from another source that may be this same cafe and
              are waiting for a decision.
            </p>
            <ul className="flex flex-col gap-1">
              {reviews.slice(0, REVIEW_LIST_LIMIT).map((review) => (
                <ReviewItem key={review.id} review={review} />
              ))}
            </ul>
            {reviews.length > REVIEW_LIST_LIMIT ? (
              <p className="text-sm text-muted-foreground">
                {`Showing the first ${REVIEW_LIST_LIMIT} of ${reviews.length.toLocaleString("en-US")}.`}
              </p>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * The conflicts of one cafe, shown above its evidence: each attribute its
 * mentions disagree on, with the values side by side, then why its identity
 * is in doubt. Render it only for a cafe `computeConflicts` reports;
 * `mentions` are the cafe's matched mentions.
 */
export function ConflictsPanel({
  conflicts,
  mentions,
}: {
  conflicts: CafeConflicts;
  mentions: readonly Mention[];
}) {
  return (
    <section data-testid="conflicts-panel" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-xl font-extrabold tracking-tight">Conflicts</h2>
        <p className="text-sm text-muted-foreground">
          Where sources disagree, or the match to this cafe is uncertain
        </p>
      </div>
      {conflicts.disagreements.map((disagreement) => (
        <Disagreement
          key={disagreement.attribute}
          disagreement={disagreement}
          dated={conflicts.newerOlder.find(
            (each) => each.attribute === disagreement.attribute,
          )}
        />
      ))}
      {conflicts.identity.reasons.length === 0 ? null : (
        <IdentityDoubt identity={conflicts.identity} mentions={mentions} />
      )}
    </section>
  );
}
