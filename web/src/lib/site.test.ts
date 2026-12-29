// @vitest-environment node
//
// Task 336, criterion 1: which addresses are the owner's pages.
//
// Surface: `isOwnerPath(pathname: string | null): boolean` in `src/lib/site.ts`
// (the file the spec suggests). It is imported by path, so a missing file
// fails these tests only.
import { describe, expect, it } from "vitest";
import { webPath } from "../../tests/helpers/repo";

async function isOwnerPath(path: string | null): Promise<unknown> {
  const file = webPath("src", "lib", "site.ts");
  const site = (await import(/* @vite-ignore */ file)) as {
    isOwnerPath: (pathname: string | null) => unknown;
  };
  return site.isOwnerPath(path);
}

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
