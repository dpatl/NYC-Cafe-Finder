// The stored addresses a public page may use: the cafe's website (task 308) and
// its one credited photo (task 312). Shared by the cafe page and the at-a-glance
// model (task 363). Pure, client safe.

import type { PublicDataset } from "./data";

export interface WebsiteLink {
  href: string;
  label: string;
}

export interface CafePhoto {
  imageUrl: string;
  sourceUrl: string;
  credit: string;
}

/** The website as a link, or null when the stored text is not a safe address. */
export function websiteLink(raw: string | null): WebsiteLink | null {
  // A backslash is read as "/" by URL parsers, so it could move the host.
  if (raw === null || /[\s\p{Cc}\\]/u.test(raw) || raw.startsWith("/")) {
    return null;
  }
  const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  // "@" or ":" before the path is a user name, a password, a port or another
  // scheme. Empty means extra slashes, which URL parsers skip to find a host.
  const authority = href.slice(href.indexOf("//") + 2).split(/[/?#]/)[0]!;
  if (!authority || /[@:]/.test(authority) || !URL.canParse(href)) return null;
  const { hostname: host, username, password, port } = new URL(href);
  if (username || password || port) return null;
  // At least one dot, and a last label that starts with a letter (no IP).
  if (!/^([^.]+\.)+[a-z][^.]*$/.test(host)) return null;
  return { href, label: host.replace(/^www\./, "") };
}

/** A safe website link that already has its scheme, so it is used as stored. */
function isAbsoluteLink(raw: string): boolean {
  return /^https?:\/\//i.test(raw) && websiteLink(raw) !== null;
}

/** The cafe's first row with two safe addresses and a credit, or null. */
export function photoOf(data: PublicDataset, id: number): CafePhoto | null {
  const row = data.photos?.find(
    (photo) =>
      photo.cafe_id === id &&
      photo.credit.trim() !== "" &&
      isAbsoluteLink(photo.image_url) &&
      isAbsoluteLink(photo.source_url),
  );
  if (row === undefined) return null;
  const { image_url: imageUrl, source_url: sourceUrl, credit } = row;
  return { imageUrl, sourceUrl, credit };
}
