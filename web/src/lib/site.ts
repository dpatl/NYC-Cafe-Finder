// Which of the site's two audiences a page is for (task 336). Pure and client
// safe.

const OWNER_ONLY_SECTIONS = ["/admin", "/conflicts", "/explore", "/map"];

/**
 * True for the owner's pages: `/cafes` itself (`/cafes/<id>` is for visitors),
 * and the owner's sections with anything below them. A null path is public.
 */
export function isOwnerPath(pathname: string | null): boolean {
  if (pathname === null) return false;
  if (pathname === "/cafes") return true;
  return OWNER_ONLY_SECTIONS.some(
    (section) => pathname === section || pathname.startsWith(`${section}/`),
  );
}

/**
 * True for the pages that are a map filling the window, which have no site
 * header, footer or page padding: `/` (task 452) and `/cafes/<anything>`
 * (task 461; only the server knows which ids there are).
 */
export function isMapPath(pathname: string | null): boolean {
  return pathname === "/" || /^\/cafes\/[^/?#]+$/.test(pathname ?? "");
}

/** The id of the cafe whose address this is, else null. */
export function cafeIdOf(pathname: string | null): number | null {
  const id = /^\/cafes\/([1-9]\d*)$/.exec(pathname ?? "")?.[1];
  return id === undefined ? null : Number(id);
}

/** What a visitor reads when the data source failed. */
export const PLAIN_PROBLEM =
  "We cannot show cafes right now. Please try again in a little while.";
