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
 * header, footer or page padding (task 452).
 */
export function isMapPath(pathname: string | null): boolean {
  return pathname === "/";
}

/** What a visitor reads when the data source failed. */
export const PLAIN_PROBLEM =
  "We cannot show cafes right now. Please try again in a little while.";
