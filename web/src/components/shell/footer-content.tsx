"use client";

// What the footer says on each kind of page (task 336): visitors get one line
// and the "Owner" link; the owner's pages get the data source label.
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { isOwnerPath } from "@/lib/site";

export function FooterContent({ sourceLabel }: { sourceLabel: ReactNode }) {
  const isOwner = isOwnerPath(usePathname());
  return (
    <>
      <div>
        <p className="font-heading text-lg font-medium">NYC Cafe Finder</p>
        <p className="text-sm text-muted-foreground">
          {isOwner
            ? "A read-only viewer of the NYC cafe data."
            : "Cafes to work from in New York, picked from what people say about them."}
        </p>
      </div>
      {isOwner ? (
        sourceLabel
      ) : (
        <Link
          href="/cafes"
          className="inline-flex min-h-11 items-center rounded-sm text-sm text-muted-foreground underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Owner
        </Link>
      )}
    </>
  );
}
