// @vitest-environment jsdom
//
// Task 461, criterion 6 in the browser: Next draws the not-found page of
// `/cafes/<id>` inside the layout that the page shares with `/`, so the view
// itself has to leave out the list, the search bar and the map there.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HomeView } from "@/components/home/home-view";
import { resetNavigation } from "./helpers/home-navigation";
import { installMatchMedia } from "./helpers/search-map";

vi.mock(
  "next/navigation",
  async () => (await import("./helpers/home-navigation")).fakeNavigation,
);
vi.mock(
  "next/link",
  async () => (await import("./helpers/home-navigation")).fakeLink,
);
vi.mock("@/components/map/map-view", () => ({
  LazyPublicMap: () => <div data-testid="map" />,
}));

afterEach(cleanup);

describe("an address under /cafes that has no cafe", () => {
  it.each(["/cafes/999999", "/cafes/abc", "/cafes/0739"])(
    "%s: the page alone",
    (address) => {
      installMatchMedia(390);
      resetNavigation(address);
      const { container } = render(
        <HomeView cafes={[]}>
          <p>Not here</p>
        </HomeView>,
      );
      expect(container.innerHTML).toBe("<p>Not here</p>");
    },
  );
});
