// Task 311: where the public cafe page's cafe is: address, website and small
// map. A part with nothing to show is left out, and so is the whole section.

import { ExternalLink } from "lucide-react";
import type { PublicCafePage } from "@/lib/public/cafe-page";
import { CafeMiniMap } from "./cafe-mini-map";

export function FindIt({ cafe }: { cafe: PublicCafePage }) {
  const { name, place, website, location } = cafe;
  if (!place.address && !website && !location) return null;
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <h2 className="text-xl">Find it</h2>
      <div className="flex flex-col items-start gap-1">
        {place.address !== undefined && (
          <address className="wrap-anywhere not-italic">
            {place.address}
          </address>
        )}
        {website !== null && (
          <a
            href={website.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-sm font-semibold wrap-anywhere text-primary underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {website.label}
            <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
          </a>
        )}
      </div>
      {location !== null && <CafeMiniMap name={name} {...location} />}
    </section>
  );
}
