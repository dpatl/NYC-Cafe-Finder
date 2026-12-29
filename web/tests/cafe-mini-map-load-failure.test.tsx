// @vitest-environment jsdom
//
// Task 309, criterion 4 ("nothing else on the page breaks") for the failure
// before the constructor: the map's own script does not arrive (offline, a
// blocker, a new deploy). In the App Router a rejected `next/dynamic` import
// is thrown while rendering, and without a catch it replaces the whole public
// page with the error page. What the box then says is left open: the spec asks
// for no new message.
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  expectPageIntact,
  heightClasses,
  loadMiniMap,
  onPage,
  settle,
} from "./helpers/cafe-mini-map";

const script = vi.hoisted(() => ({ requested: 0, loaderDone: false }));
vi.mock("maplibre-gl", () => {
  script.requested += 1;
  throw new Error("Loading chunk failed");
});
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
// Records when the lazy loader has finished, whether it rejected or the
// component caught the error itself, so the test does not look too early.
vi.mock("next/dynamic", async () => {
  const helpers = await import("./helpers/cafe-mini-map");
  const { default: real } = await helpers.appRouterDynamic();
  const dynamic = real as (loader: () => Promise<unknown>, o: unknown) => void;
  return {
    default: (loader: () => Promise<unknown>, options: unknown) =>
      dynamic(
        () =>
          loader().finally(() => {
            script.loaderDone = true;
          }),
        options,
      ),
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("criterion 4: a map script that fails to load leaves the page and the height", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const MiniMap = await loadMiniMap();
  const { container } = render(
    onPage(MiniMap, { name: "N25", latitude: 40.7588, longitude: -73.8301 }),
  );
  const loading = heightClasses(container.innerHTML);
  await vi.waitFor(() => expect(script.loaderDone).toBe(true), 5000);
  expect(script.requested).toBe(1);
  // React keeps a placeholder up for 300ms before it shows what comes next, an
  // error included; looking sooner would pass whatever the component does.
  await settle(1000);
  expectPageIntact();
  expect(heightClasses(container.innerHTML)).toEqual(loading);
});
