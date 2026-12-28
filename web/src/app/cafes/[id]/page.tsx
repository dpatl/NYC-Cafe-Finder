// The public cafe page (task 311): verdicts, place, website and map, and never
// a quote or source; opening hours and a credited photo when known (task 312).
// Only the page model of `publicCafePage` reaches the
// components, so nothing else reaches the browser. Query parameters are
// ignored.
import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CafePhoto } from "@/components/cafe/cafe-photo";
import { FindIt } from "@/components/cafe/find-it";
import { OpeningHours } from "@/components/cafe/opening-hours";
import { WorkingHere } from "@/components/cafe/working-here";
import { DataSourceProblem } from "@/components/data-source-problem";
import { parseCafeId } from "@/lib/cafes/detail";
import { getDataset } from "@/lib/data";
import { publicCafePage, type PublicCafePage } from "@/lib/public/cafe-page";
import { toPublicDataset } from "@/lib/public/data";

export const dynamic = "force-dynamic";

interface CafeProps {
  params: Promise<{ id: string }>;
}

/**
 * The page model, null when there is no such page, or the message of a data
 * source problem, as on /cafes.
 */
async function loadCafe(
  segment: string,
): Promise<PublicCafePage | { problem: string } | null> {
  const id = parseCafeId(segment);
  if (id === null) return null;
  try {
    return publicCafePage(toPublicDataset(await getDataset()), id);
  } catch (error) {
    if (error instanceof Error && error.name === "DataSourceError") {
      return { problem: error.message };
    }
    throw error;
  }
}

/** The name and place, then each fact: "Name, address, borough. Fact." */
function describe({ name, place, facts }: PublicCafePage): string {
  const location = [place.address, place.borough].flatMap((part) =>
    part ? [part.trim().replace(/[\s,.]+$/, "")] : [],
  );
  // The name is kept whole: it may end in a full stop of its own.
  const where = [name, ...location].join(", ");
  const about = facts.map(({ label }) => label).join(", ");
  const end = where.endsWith(".") ? "" : ".";
  return about === "" ? `${where}${end}` : `${where}${end} ${about}.`;
}

export async function generateMetadata({
  params,
}: CafeProps): Promise<Metadata> {
  const cafe = await loadCafe((await params).id);
  if (cafe === null || "problem" in cafe) return {};
  return {
    title: `${cafe.name} | NYC Cafe Finder`,
    description: describe(cafe),
  };
}

/** The line under the name; the full address is under "Find it". */
function placeLine({ address, borough, zipcode }: PublicCafePage["place"]) {
  if (borough) return zipcode ? `${borough} ${zipcode}` : borough;
  return address ?? zipcode;
}

export default async function CafePage({ params }: CafeProps) {
  const cafe = await loadCafe((await params).id);
  if (cafe === null) notFound();
  if ("problem" in cafe) return <DataSourceProblem message={cafe.problem} />;
  const where = placeLine(cafe.place);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 lg:max-w-5xl">
      <Link
        href="/"
        className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-sm font-semibold text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Back to the search
      </Link>
      {cafe.photo !== null && (
        // Keyed: a failed image must not hide the next cafe's photo.
        <CafePhoto key={cafe.photo.imageUrl} name={cafe.name} {...cafe.photo} />
      )}
      <header className="flex flex-col gap-2 border-t border-foreground pt-4">
        <h1 className="text-2xl wrap-anywhere sm:text-3xl">{cafe.name}</h1>
        {where !== undefined && (
          <p className="wrap-anywhere text-muted-foreground">{where}</p>
        )}
      </header>
      <div className="mt-2 grid grid-cols-1 gap-8 lg:grid-cols-2 lg:items-start">
        <WorkingHere facts={cafe.facts} noInfoOn={cafe.noInfoOn} />
        {cafe.hours === null ? (
          <FindIt cafe={cafe} />
        ) : (
          <div className="flex min-w-0 flex-col gap-8">
            <OpeningHours lines={cafe.hours} />
            <FindIt cafe={cafe} />
          </div>
        )}
      </div>
    </div>
  );
}
