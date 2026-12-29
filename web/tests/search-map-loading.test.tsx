// @vitest-environment jsdom
//
// Task 333, criteria 4 and 5: where no map is seen, MapLibre's script is not
// even requested. The other tests only see that no map was created. Also what
// the server sends, the file's own rules and the two documents.
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readWeb } from "./helpers/repo";
import {
  cafe,
  installMatchMedia,
  loadSearchMap,
  settle,
} from "./helpers/search-map";

const script = vi.hoisted(() => ({ requested: 0 }));
vi.mock("maplibre-gl", async () => {
  script.requested += 1;
  return (await import("./helpers/fake-maplibre")).maplibreModule;
});
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

const CAFES = [cafe(417, -73.9857, 40.7484), cafe(2903, -73.9442, 40.6782)];
const SOURCE = ["src", "components", "search", "search-map.tsx"] as const;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// One test, in this order: a module is only requested once per file.
it("criteria 4 and 5: MapLibre is requested only once a map is to be seen", async () => {
  const SearchMap = await loadSearchMap();
  installMatchMedia(390);
  const view = render(<SearchMap cafes={CAFES} openOnPhone={false} />);
  await settle(500);
  expect(script.requested, "phone, closed").toBe(0);
  view.rerender(<SearchMap cafes={[cafe(1, null, null)]} openOnPhone />);
  await settle(500);
  expect(script.requested, "no coordinates").toBe(0);
  view.rerender(<SearchMap cafes={CAFES} openOnPhone />);
  await waitFor(() => expect(script.requested).toBe(1), {
    timeout: 5000,
  });
});

describe("criterion 5: the server cannot know the width", () => {
  it("renders without a window, and a wide screen takes over without a mismatch", async () => {
    const SearchMap = await loadSearchMap();
    const page = <SearchMap cafes={CAFES} openOnPhone={false} />;
    vi.stubGlobal("window", undefined);
    let html: string;
    try {
      html = renderToString(page);
    } finally {
      vi.unstubAllGlobals();
    }
    installMatchMedia(1440);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();
    const box = document.createElement("div");
    box.innerHTML = html;
    document.body.append(box);
    let root: Root;
    await act(async () => {
      root = hydrateRoot(box, page, { onRecoverableError });
    });
    await settle();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    act(() => root.unmount());
    box.remove();
  });
});

describe("criterion 8: the source and the documents", () => {
  it('starts with "use client" and shares the one lazy loader', () => {
    const source = readWeb(...SOURCE);
    const first = source
      .split(/\r?\n/)
      .find((line) => line.trim() !== "" && !line.trim().startsWith("//"));
    expect(first?.trim()).toMatch(/^["']use client["'];?$/);
    expect(source).toMatch(/\bLazyPublicMap\b/);
    expect(source).not.toMatch(
      /from ["'](?:@\/lib\/map\/map|@\/lib\/public\/data|maplibre-gl)["']/,
    );
    expect(source).not.toContain("dangerouslySetInnerHTML");
  });

  it("README.md and DESIGN.md describe the search map", () => {
    expect(readWeb("README.md").includes("search-map.tsx"), "README").toBe(
      true,
    );
    expect(/search map/i.test(readWeb("DESIGN.md")), "DESIGN").toBe(true);
  });
});
