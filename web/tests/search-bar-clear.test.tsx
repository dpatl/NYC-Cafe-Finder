// @vitest-environment jsdom
// Task 459: found in the browser check. The cross of the search box stands on a
// round, quiet face, as in the b-search mockup.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SearchBar } from "@/components/home/search-bar";

afterEach(cleanup);

describe("the clear control of the search box", () => {
  it.each([
    ["link", "devocion"],
    ["button", ""],
  ])("draws its cross on a muted circle (%s)", (role, q) => {
    render(<SearchBar q={q} tapped={[]} cleared={0} onSearch={() => {}} />);
    if (q === "") {
      const box = screen.getByRole<HTMLInputElement>("searchbox");
      fireEvent.input(box, { target: { value: "a" } });
    }
    const face = screen.getByRole(role, { name: "Clear search" }).children[0]!;
    expect(face.className).toContain("bg-muted");
    expect(face.className).toContain("rounded-full");
  });
});
