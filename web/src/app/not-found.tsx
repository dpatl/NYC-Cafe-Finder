// Unknown addresses and unknown cafes (task 240). The smoke run matches the
// heading in raw HTML and script data, so keep quotes and `&<>` out of it.
import Link from "next/link";
import { MapPagePadding } from "@/components/shell/map-page-padding";

export default function NotFound() {
  return (
    <MapPagePadding>
      <div className="flex max-w-prose flex-col items-start gap-4">
        <h1 className="text-2xl">Nothing at this address</h1>
        <p>
          The page or cafe you asked for is not here. The link may be wrong or
          out of date.
        </p>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-sm font-semibold text-primary underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Back to the search
        </Link>
      </div>
    </MapPagePadding>
  );
}
