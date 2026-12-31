// Tasks 461 and 463: what the cafe sheet says: the header that also shows at
// peek, then the summary, the buttons, what people like and complain about,
// what else is known, the hours and the address. A part with nothing to show is
// left out with its heading. The photo (`cafe-photo`) is above the header.
// Task 464: a cafe without work facts also offers work-friendly cafes near it.

import {
  Check,
  ExternalLink,
  Globe,
  MapPin,
  Minus,
  Navigation,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { CafeRow } from "@/components/ui/cafe-row";
import { FactIcon } from "@/components/ui/fact-icon";
import { isScore, Score } from "@/components/ui/score";
import type { CafeSheet, SheetFact, SheetPoint } from "@/lib/public/cafe-sheet";
import type { NearbyCafe } from "@/lib/public/nearby";
import { OpeningHours } from "./opening-hours";

export function CafeHeading({
  name,
  area,
  score = null,
}: {
  name: string;
  area: string | null;
  /** Shown only from 1 to 10. No score is approved yet (task 358). */
  score?: number | null;
}) {
  // Takes the focus when the cafe is opened (task 462).
  const title = (
    <h1
      tabIndex={-1}
      className="min-w-0 rounded-sm text-2xl leading-tight wrap-anywhere outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {name}
    </h1>
  );
  return (
    <div className="px-5 pt-1 pb-3 wide:pt-4">
      {isScore(score) ? (
        <div className="flex items-start justify-between gap-3">
          {title} <Score value={score} />
        </div>
      ) : (
        title
      )}
      {area !== null && (
        <p className="mt-0.5 wrap-anywhere text-muted-foreground">{area}</p>
      )}
    </div>
  );
}

/** A link that leaves the site, in a new tab. */
function Away({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      {children}
    </a>
  );
}

function Row({ mark, label }: { mark: ReactNode; label: string }) {
  return (
    <li className="flex items-center gap-3 px-3.5 py-2.5">
      {mark}
      <span className="min-w-0 font-semibold wrap-anywhere">{label}</span>
    </li>
  );
}

/** A mark that is not one of the three fact icons, in the same space. */
function Mark({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-7 shrink-0 items-center justify-center text-muted-foreground"
    >
      {children}
    </span>
  );
}

/** A heading over grouped rows; nothing at all without rows. */
function Rows({ title, children }: { title: string; children: ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg">{title}</h2>
      <ul className="divide-y divide-border rounded-xl bg-muted">{children}</ul>
    </section>
  );
}

const icon = (fact: NonNullable<SheetFact["icon"]>) => (
  <FactIcon fact={fact} size="sheet" />
);

/** The icon of a liked point; a check for what has none. */
const LIKE_ICONS: Partial<
  Record<SheetPoint["subject"], NonNullable<SheetFact["icon"]>>
> = { wifi: "wifi", outlets: "outlets", noise: "quiet" };

function likeMark(subject: SheetPoint["subject"]): ReactNode {
  const fact = LIKE_ICONS[subject];
  return fact ? (
    icon(fact)
  ) : (
    <Mark>
      <Check className="size-4.5 text-primary" />
    </Mark>
  );
}

/**
 * Cards that each open another cafe in this sheet, taking this cafe's history
 * entry (task 462). The border sets them off from the sheet, which has their
 * colour.
 */
function Nearby({ cafes }: { cafes: readonly NearbyCafe[] }) {
  if (cafes.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg">Work-friendly cafes nearby</h2>
      <ul className="flex flex-col gap-2">
        {cafes.map(({ id, name, area, facts, distance }) => (
          <li key={id} className="rounded-xl border border-border shadow-float">
            <CafeRow
              name={name}
              href={`/cafes/${id}`}
              area={area === null ? distance : `${area} · ${distance}`}
              facts={facts}
              replace
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CafeDetails({
  sheet,
  nearby,
}: {
  sheet: CafeSheet;
  nearby: readonly NearbyCafe[];
}) {
  const {
    summary,
    directions,
    website,
    likes,
    complaints,
    goodToKnow,
    hours,
    address,
  } = sheet;
  const pointed = likes.length + complaints.length;
  const quiet =
    pointed + goodToKnow.length === 0
      ? "Not enough info yet to say what it is like to work here."
      : pointed === 0 && !sheet.enoughForSummary
        ? "Not enough info yet for a summary."
        : null;

  return (
    <div className="flex flex-col gap-4 px-5 pb-5">
      {summary.length > 0 && (
        <p className="wrap-anywhere">{summary.join(" ")}</p>
      )}
      {(directions !== null || website !== null) && (
        <div className="flex gap-2.5">
          {directions !== null && (
            <Button asChild size="touch" className="flex-1 px-4">
              <Away href={directions.google}>
                <Navigation aria-hidden="true" className="fill-current" />
                Directions
              </Away>
            </Button>
          )}
          {website !== null && (
            <Button
              asChild
              variant="secondary"
              size="touch"
              className="flex-1 px-4"
            >
              <Away href={website.href}>
                <Globe aria-hidden="true" />
                Website
              </Away>
            </Button>
          )}
        </div>
      )}
      <Rows title="What people like">
        {likes.map(({ subject, label }) => (
          <Row key={label} label={label} mark={likeMark(subject)} />
        ))}
      </Rows>
      <Rows title="What people complain about">
        {complaints.map(({ label }) => (
          <Row
            key={label}
            label={label}
            mark={
              <Mark>
                <Minus className="size-4.5" />
              </Mark>
            }
          />
        ))}
      </Rows>
      <Rows title="Good to know">
        {goodToKnow.map((fact) => (
          <Row
            key={fact.label}
            label={fact.label}
            mark={
              fact.icon !== null ? (
                icon(fact.icon)
              ) : (
                <Mark>
                  <span className="size-2 rounded-full bg-muted-foreground" />
                </Mark>
              )
            }
          />
        ))}
      </Rows>
      {quiet !== null && <p className="text-muted-foreground">{quiet}</p>}
      {hours !== null && <OpeningHours lines={hours} />}
      <Nearby cafes={nearby} />
      {address !== null && (
        <section className="flex flex-col gap-1">
          <h2 className="text-lg">Address</h2>
          <address className="flex items-start gap-3 not-italic">
            <MapPin
              aria-hidden="true"
              className="mt-0.5 size-4.5 shrink-0 text-muted-foreground"
            />
            <span className="min-w-0 wrap-anywhere">{address}</span>
          </address>
          {directions !== null && (
            <Away
              href={directions.apple}
              className="ml-7.5 inline-flex min-h-11 items-center gap-1.5 self-start rounded-sm text-sm text-primary underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Open in Apple Maps
              <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
            </Away>
          )}
        </section>
      )}
    </div>
  );
}
