// The public cafe (task 461): its sheet over the map that the layout draws. The
// model is `cafeSheet`; only what it says reaches the browser, never a quote or
// source. Query parameters are ignored. A data source problem is said by the
// layout, so this page then says nothing.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CafePhoto } from "@/components/cafe/cafe-photo";
import { CafeDetails, CafeHeading } from "@/components/cafe/sheet-content";
import { CafeSheet } from "@/components/home/cafe-sheet";
import { parseCafeId } from "@/lib/cafes/detail";
import { getDataset } from "@/lib/data";
import { publicCafePage } from "@/lib/public/cafe-page";
import { cafeSheet, type CafeSheet as Model } from "@/lib/public/cafe-sheet";
import { toPublicDataset } from "@/lib/public/data";
import { nearbyWorkCafes, type NearbyCafe } from "@/lib/public/nearby";

export const dynamic = "force-dynamic";

interface CafeProps {
  params: Promise<{ id: string }>;
}

/**
 * The sheet's model, the public facts and the cafes to suggest, null when there
 * is no such cafe, or "problem" when the data source failed.
 */
async function loadCafe(
  segment: string,
): Promise<
  { sheet: Model; facts: string[]; nearby: NearbyCafe[] } | "problem" | null
> {
  const id = parseCafeId(segment);
  if (id === null) return null;
  try {
    const data = toPublicDataset(await getDataset());
    const sheet = cafeSheet(data, id);
    const page = publicCafePage(data, id);
    if (sheet === null || page === null) return null;
    return {
      sheet,
      facts: page.facts.map(({ label }) => label),
      nearby: nearbyWorkCafes(data, id),
    };
  } catch (error) {
    if (error instanceof Error && error.name === "DataSourceError") {
      return "problem";
    }
    throw error;
  }
}

/** The name and place, then each fact: "Name, address. Fact." */
function describe({ name, address, area }: Model, facts: string[]): string {
  const place = (address ?? area)?.replace(/[\s,.]+$/, "");
  // The name is kept whole: it may end in a full stop of its own.
  const where = place ? `${name}, ${place}` : name;
  const end = where.endsWith(".") ? "" : ".";
  const about = facts.join(", ");
  return about === "" ? `${where}${end}` : `${where}${end} ${about}.`;
}

export async function generateMetadata({
  params,
}: CafeProps): Promise<Metadata> {
  const cafe = await loadCafe((await params).id);
  if (cafe === null || cafe === "problem") return {};
  return {
    title: `${cafe.sheet.name} | NYC Cafe Finder`,
    description: describe(cafe.sheet, cafe.facts),
  };
}

export default async function CafePage({ params }: CafeProps) {
  const cafe = await loadCafe((await params).id);
  if (cafe === null) notFound();
  if (cafe === "problem") return null;
  const { sheet, nearby } = cafe;

  return (
    // Keyed: every cafe's sheet opens at half.
    <CafeSheet
      key={sheet.id}
      id={sheet.id}
      label={sheet.name}
      header={
        <>
          {sheet.photo !== null && (
            // Keyed: a failed image must not hide the next cafe's photo.
            <CafePhoto
              key={sheet.photo.imageUrl}
              name={sheet.name}
              {...sheet.photo}
            />
          )}
          <CafeHeading name={sheet.name} area={sheet.area} />
        </>
      }
    >
      <CafeDetails sheet={sheet} nearby={nearby} />
    </CafeSheet>
  );
}
