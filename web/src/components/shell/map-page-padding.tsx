// Task 461: a map page has no page padding, but what stands on its address in
// place of the map (not found, an error) needs it. Elsewhere `SiteShell` gives
// it, so this adds nothing.
"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { isMapPath } from "@/lib/site";

export function MapPagePadding({ children }: { children: ReactNode }) {
  if (!isMapPath(usePathname())) return children;
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">{children}</div>
  );
}
