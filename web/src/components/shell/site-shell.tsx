// Task 452: the frame of a page: header, padded <main> and footer. A map page
// (`isMapPath`) has only an unpadded <main>. Client, since a layout does not
// know its path and stays mounted from page to page.
"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { isMapPath } from "@/lib/site";

export function SiteShell({
  header,
  footer,
  children,
}: {
  header: ReactNode;
  footer: ReactNode;
  children: ReactNode;
}) {
  const map = isMapPath(usePathname());
  return (
    <>
      {map ? null : header}
      <main
        className={
          map ? undefined : "mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6"
        }
      >
        {children}
      </main>
      {map ? null : footer}
    </>
  );
}
