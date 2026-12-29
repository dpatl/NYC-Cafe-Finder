// @vitest-environment jsdom
//
// Task 335, criterion 6: on a phone the list of the home page does not even
// request MapLibre's script; one tap on "Map" does. One test, in this order:
// a module is only requested once per file.
import { cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  EXAMPLE,
  follow,
  mapLink,
  openHome,
  resultIds,
} from "./helpers/home-page";
import { deepFreeze, loadFixture } from "./helpers/rows";
import { installMatchMedia, settle } from "./helpers/search-map";

const script = vi.hoisted(() => ({ requested: 0 }));
const state = vi.hoisted(() => ({ data: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("maplibre-gl", async () => {
  script.requested += 1;
  return (await import("./helpers/fake-maplibre")).maplibreModule;
});
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("@/lib/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDataset: () => Promise.resolve(state.data),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import("./helpers/home-navigation")).fakeNavigation,
}));

afterEach(cleanup);

it("criterion 6: MapLibre is requested after a tap on Map, not before", async () => {
  state.data = deepFreeze(loadFixture());
  installMatchMedia(390);
  for (const q of ["", EXAMPLE, "wifi"]) {
    expect(resultIds(await openHome(q)).length).toBeGreaterThan(0);
    await settle(300);
    expect(script.requested, `the list of ${JSON.stringify(q)}`).toBe(0);
  }
  const link = mapLink(await openHome(EXAMPLE));
  expect(link, "a Map link").not.toBeNull();
  await follow(link!);
  await waitFor(() => expect(script.requested).toBe(1), { timeout: 5000 });
});
