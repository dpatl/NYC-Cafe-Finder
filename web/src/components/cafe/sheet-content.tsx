// Task 461: what the cafe sheet says: the header that also shows at peek, then
// the buttons, what is known and the address. A part with nothing to show is
// left out with its heading. Photo and hours keep their look until task 463.

import { ExternalLink, Globe, MapPin, Navigation } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FactIcon } from "@/components/ui/fact-icon";
import type { CafeSheet, SheetFact } from "@/lib/public/cafe-sheet";
import { CafePhoto } from "./cafe-photo";
import { OpeningHours } from "./opening-hours";

export function CafeHeading({
  name,
  area,
}: {
  name: string;
  area: string | null;
}) {
  return (
    <div className="px-5 pt-1 pb-3 wide:pt-4">
      {/* Takes the focus when the cafe is opened (task 462). */}
      <h1
        tabIndex={-1}
        className="rounded-sm text-2xl leading-tight wrap-anywhere outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {name}
      </h1>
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

function Fact({ label, icon }: Pick<SheetFact, "label" | "icon">) {
  return (
    <li className="flex items-center gap-3 px-3.5 py-2.5">
      {icon !== null ? (
        <FactIcon fact={icon} size="sheet" />
      ) : (
        <span
          aria-hidden="true"
          className="flex size-7 shrink-0 items-center justify-center"
        >
          <span className="size-2 rounded-full bg-muted-foreground" />
        </span>
      )}
      <span className="min-w-0 font-semibold wrap-anywhere">{label}</span>
    </li>
  );
}

export function CafeDetails({ sheet }: { sheet: CafeSheet }) {
  const { name, photo, directions, website, goodToKnow, hours, address } =
    sheet;
  // What is liked or complained of comes with task 463, but it is known.
  const nothingKnown =
    goodToKnow.length + sheet.likes.length + sheet.complaints.length === 0;

  return (
    <div className="flex flex-col gap-4 px-5 pb-5">
      {photo !== null && (
        // Keyed: a failed image must not hide the next cafe's photo.
        <CafePhoto key={photo.imageUrl} name={name} {...photo} />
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
      {goodToKnow.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg">Good to know</h2>
          <ul className="divide-y divide-border rounded-xl bg-muted">
            {goodToKnow.map(({ label, icon }) => (
              <Fact key={label} label={label} icon={icon} />
            ))}
          </ul>
        </section>
      )}
      {nothingKnown && (
        <p className="text-muted-foreground">
          Not enough info yet to say what it is like to work here.
        </p>
      )}
      {hours !== null && <OpeningHours lines={hours} />}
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
