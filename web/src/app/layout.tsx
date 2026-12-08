import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "NYC Cafe Finder",
  description: "Read-only viewer for the NYC Cafe Finder data.",
};

const NAV_LINKS = [
  { href: "/cafes", label: "Cafes" },
  { href: "/conflicts", label: "Conflicts" },
  { href: "/explore", label: "Explore" },
] as const;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-background text-foreground antialiased">
        <header className="border-b-2 border-border bg-secondary text-secondary-foreground">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-6 py-4">
            <Link href="/" className="text-xl font-extrabold tracking-tight">
              NYC Cafe Finder
            </Link>
            <nav aria-label="Main" className="flex items-center gap-2">
              {NAV_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="rounded-md border-2 border-transparent px-3 py-1.5 text-sm font-bold hover:border-border hover:bg-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {link.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-6 py-8">{children}</main>
      </body>
    </html>
  );
}
