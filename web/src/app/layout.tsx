import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SiteFooter } from "@/components/shell/site-footer";
import { SiteHeader } from "@/components/shell/site-header";
import { SiteShell } from "@/components/shell/site-shell";
import { getDataset } from "@/lib/data";
import type { DatasetMeta } from "@/lib/data/types";
import "./globals.css";

// The owner's footer shows where the data came from, so the shell is rendered on each
// request like the data pages; the build never reads the data.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "NYC Cafe Finder",
  description:
    "Cafes to work from in New York, picked from what people say about them.",
};

/** The loaded dataset's meta, or null when the source failed (pages say why). */
async function loadedMeta(): Promise<DatasetMeta | null> {
  try {
    return (await getDataset()).meta;
  } catch {
    return null;
  }
}

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const meta = await loadedMeta();
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col bg-background text-foreground antialiased">
        <SiteShell header={<SiteHeader />} footer={<SiteFooter meta={meta} />}>
          {children}
        </SiteShell>
      </body>
    </html>
  );
}
