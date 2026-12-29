// Task 104: `web/src/app/error.tsx` shows a DataSourceError in plain words
// instead of an empty app.
//
// Expected from the implementation: `src/app/error.tsx`, a client component
// (first line "use client") whose default export takes Next's error props
// `{ error: Error & { digest?: string }; reset: () => void }`.
//
// An error thrown while rendering on the server reaches this component as a
// copy: it is no longer an instance of the class, but it keeps its `name` and,
// in `next dev`, its message. So the page has to go by `error.name`.
//
// Amended by task 336: that wording is the owner's, so those tests open the
// page at /cafes. On a public path a visitor reads other words.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ErrorPage from "@/app/error";
import { assertNotEmpty } from "@/lib/data/empty";
import { DataSourceError } from "@/lib/data/source";
import { makeDataset } from "@/lib/data/testing";
import { ownerWordsIn } from "./helpers/visitor-words";

const state = vi.hoisted(() => ({ path: "/cafes" as string | null }));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  usePathname: () => state.path,
}));

beforeEach(() => {
  state.path = "/cafes";
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const UNKNOWN_SOURCE =
  'CAFE_DATA_SOURCE is "bogus". Use "fixture" or "supabase".';

function text(): string {
  return document.body.textContent ?? "";
}

describe("spec: error.tsx shows a DataSourceError message in plain words", () => {
  it("shows the message of a DataSourceError", () => {
    render(
      <ErrorPage error={new DataSourceError(UNKNOWN_SOURCE)} reset={vi.fn()} />,
    );
    expect(screen.getByText(UNKNOWN_SOURCE, { exact: false })).toBeTruthy();
  });

  it("shows the message of a DataSourceError that crossed from the server (same name, no longer an instance)", () => {
    const copy = Object.assign(new Error(UNKNOWN_SOURCE), {
      name: "DataSourceError",
      digest: "1234567890",
    });
    render(<ErrorPage error={copy} reset={vi.fn()} />);
    expect(screen.getByText(UNKNOWN_SOURCE, { exact: false })).toBeTruthy();
  });

  it("shows the real empty-data message, which names row-level security", () => {
    let thrown: unknown;
    try {
      assertNotEmpty(makeDataset({ cafeCount: 0 }));
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(DataSourceError);
    render(<ErrorPage error={thrown as Error} reset={vi.fn()} />);
    expect(text()).toMatch(/row[- ]level security/i);
  });

  it("has a heading, and shows no stack trace, digest or class name", () => {
    const error = Object.assign(new DataSourceError(UNKNOWN_SOURCE), {
      digest: "DIGEST-9f3a",
    });
    render(<ErrorPage error={error} reset={vi.fn()} />);
    expect(screen.getAllByRole("heading").length).toBeGreaterThan(0);
    expect(text()).not.toMatch(/\n?\s+at .+\(.+:\d+:\d+\)/);
    expect(text()).not.toContain("DIGEST-9f3a");
    expect(text()).not.toContain("DataSourceError");
    expect(text()).not.toMatch(/undefined|\[object/);
  });

  it("renders the message as text, not as markup", () => {
    const message = 'Bad value <img src=x onerror="alert(1)"> & <b>bold</b>';
    const { container } = render(
      <ErrorPage error={new DataSourceError(message)} reset={vi.fn()} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(text()).toContain(message);
  });

  it("still shows something readable for any other error, and for one with no message", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const first = render(
      <ErrorPage
        error={new TypeError("x is not a function")}
        reset={vi.fn()}
      />,
    );
    expect(screen.getAllByRole("heading").length).toBeGreaterThan(0);
    expect(text().trim().length).toBeGreaterThan(10);
    first.unmount();

    const empty = Object.assign(new Error(""), { name: "DataSourceError" });
    render(<ErrorPage error={empty} reset={vi.fn()} />);
    expect(screen.getAllByRole("heading").length).toBeGreaterThan(0);
    expect(text().trim().length).toBeGreaterThan(10);
    expect(text()).not.toMatch(/undefined|\[object/);
  });
});

describe("task 336, criterion 6: the wording by path", () => {
  const problem = () =>
    Object.assign(new DataSourceError(UNKNOWN_SOURCE), { digest: "D-9f3a" });
  const crash = () =>
    new TypeError("rows.map of the database is not a function");

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it.each(["/", "/cafes/739", "/cafes/999999", "/mapping", "/nope", null])(
    "at %s a visitor reads no owner word, setting or detail",
    (path) => {
      state.path = path;
      const empty = Object.assign(new Error(""), { name: "DataSourceError" });
      for (const error of [problem(), empty, crash()]) {
        const { container, unmount } = render(
          <ErrorPage error={error} reset={vi.fn()} />,
        );
        expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
        expect(text().split(/\s+/).length).toBeGreaterThan(5);
        expect(ownerWordsIn(text())).toEqual([]);
        expect(text()).not.toMatch(/console|terminal|setting|restart/i);
        expect(container.innerHTML).not.toMatch(
          /bogus|rows\.map|TypeError|DataSourceError|D-9f3a|undefined/,
        );
        unmount();
      }
    },
  );

  it("a visitor reads the plain message for a data source problem", () => {
    state.path = "/";
    render(<ErrorPage error={problem()} reset={vi.fn()} />);
    expect(text()).toContain("We cannot show cafes right now.");
  });

  it.each(["/cafes", "/admin/cafes/739", "/conflicts", "/explore", "/map"])(
    "at %s the owner reads today's wording",
    (path) => {
      state.path = path;
      const first = render(<ErrorPage error={problem()} reset={vi.fn()} />);
      expect(text()).toContain("The viewer could not load its data");
      expect(text()).toContain(UNKNOWN_SOURCE);
      expect(text()).toContain(
        "Fix the setting, restart the viewer, then try again.",
      );
      first.unmount();
      render(<ErrorPage error={crash()} reset={vi.fn()} />);
      expect(text()).toContain("Something went wrong");
      expect(text()).toContain(
        "The details are in the browser console and the terminal running the viewer.",
      );
    },
  );

  it.each(["/", "/cafes/739", "/nope", "/cafes", "/map"])(
    'at %s "Try again" asks for the page again',
    (path) => {
      state.path = path;
      for (const error of [problem(), crash()]) {
        const reset = vi.fn();
        const { unmount } = render(<ErrorPage error={error} reset={reset} />);
        fireEvent.click(screen.getByRole("button", { name: "Try again" }));
        expect(reset).toHaveBeenCalledTimes(1);
        unmount();
      }
    },
  );
});
