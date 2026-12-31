// The home page (task 452): a map that fills the window, a search bar on it and
// the list of cafes in a sheet, all drawn by the layout (task 461). The search
// and the chips are in the address, `/?q=...&with=...`, which the view reads
// (task 455); other parameters, such as the old `page` and `view`, are ignored.
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "NYC Cafe Finder: find a cafe to work from",
  description:
    "Find a New York cafe to work from: search by neighborhood for quiet, outlets, Wi-Fi, laptops and seats.",
};

export default function HomePage() {
  return <h1 className="sr-only">Find a cafe to work from</h1>;
}
