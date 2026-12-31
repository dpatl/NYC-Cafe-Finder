// @vitest-environment node
//
// Task 336, criterion 1: which addresses are the owner's pages.
//
// Surface: `isOwnerPath(pathname: string | null): boolean` in `src/lib/site.ts`
// (the file the spec suggests). It is imported by path, so a missing file
// fails these tests only.
import { describe, expect, it } from "vitest";
import { webPath } from "../../tests/helpers/repo";

type PathCheck = (pathname: string | null) => unknown;

async function site(): Promise<Record<string, PathCheck>> {
  const file = webPath("src", "lib", "site.ts");
  return (await import(/* @vite-ignore */ file)) as Record<string, PathCheck>;
}

const isOwnerPath = async (path: string | null) =>
  (await site()).isOwnerPath!(path);

describe("criterion 1: isOwnerPath", () => {
  it.each([
    "/cafes",
    "/admin",
    "/admin/cafes",
    "/admin/cafes/739",
    "/admin/cafes/999999",
    "/conflicts",
    "/conflicts/anything",
    "/explore",
    "/explore/a/b",
    "/map",
    "/map/739",
  ])("%s is the owner's", async (path) => {
    expect(await isOwnerPath(path)).toBe(true);
  });

  it.each([
    ["no path", null],
    ["an empty path", ""],
    ["the home page", "/"],
    ["the public cafe page", "/cafes/739"],
    ["a cafe page with an unknown id", "/cafes/999999"],
    ["a cafe page with no id in it", "/cafes/abc"],
    ["an address under a cafe page", "/cafes/739/extra"],
    ["an unknown address", "/nothing-here"],
    ["a longer word starting with /map", "/mapping"],
    ["a longer word starting with /cafes", "/cafes-old"],
    ["a longer word starting with /explore", "/explorer/1"],
    ["a longer word starting with /conflicts", "/conflicts-2"],
    ["a longer word starting with /admin", "/administrator"],
    ["a longer word starting with /admin, deeper", "/admin-old/cafes/739"],
    ["the start of an owner address", "/adm"],
    ["an owner address deeper in the path", "/nope/admin/cafes/739"],
    ["an owner section under a cafe", "/cafes/map"],
    ["another case", "/Explore"],
    ["no slash in front", "explore"],
    ["an accented look-alike", "/caf%C3%A9s"],
    ["a zero-width character", "/map\u200b"],
    ["white space in front", " /map"],
    ["a name every object has", "/constructor"],
    ["a dot in place of a slash", "/map.html"],
    ["Next's own address for not found", "/_not-found"],
  ])("%s (%j) is public", async (_label, path) => {
    expect(await isOwnerPath(path)).toBe(false);
  });
});

// Task 452, criterion 1: the pages that fill the window with the map, without
// the site's header and footer. The name is the spec's example.
describe("task 452: isMapPath", () => {
  it("is true for the home page", async () => {
    expect((await site()).isMapPath!("/")).toBe(true);
  });

  // Task 461: a cafe opens over the same map; also an id that no cafe has,
  // which only the server knows.
  it.each(["/cafes/739", "/cafes/1", "/cafes/999999"])(
    "is true for %j",
    async (path) => {
      expect((await site()).isMapPath!(path)).toBe(true);
    },
  );

  it.each([
    null,
    "",
    " ",
    "//",
    "/ ",
    "/?q=wifi",
    "/\u200b",
    "/cafes",
    "/cafes/",
    "/cafes?q=wifi",
    "/cafes/739/extra",
    "/cafes-old/739",
    "/Cafes/739",
    "/nope/cafes/739",
    "/map",
    "/map/739",
    "/mapping",
    "/admin",
    "/admin/cafes/739",
    "/conflicts",
    "/explore",
    "/nothing-here",
    "/_not-found",
  ])("is false for %j", async (path) => {
    expect((await site()).isMapPath!(path)).toBe(false);
  });
});
