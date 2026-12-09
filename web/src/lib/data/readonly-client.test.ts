// @vitest-environment node
//
// Task 112: when a table holds an exact multiple of 1,000 rows, the next page
// starts past the end and PostgREST may answer 416 (range not satisfiable)
// instead of 200 with no rows. `selectAll` treats that as an empty last page.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const answers = vi.hoisted(() => [] as unknown[]);
const setup = vi.hoisted(() => ({ createError: null as Error | null }));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => {
    if (setup.createError !== null) throw setup.createError;
    return {
      from: () => {
        const builder: Record<string, unknown> = {};
        for (const method of ["select", "is", "not", "eq", "order", "range"])
          builder[method] = () => builder;
        builder.then = (resolve: (value: unknown) => unknown) =>
          Promise.resolve(answers.shift()).then(resolve);
        return builder;
      },
    };
  },
}));

const connection = { url: "http://127.0.0.1:54321", key: "unit-test-key" };

afterEach(() => {
  answers.length = 0;
  setup.createError = null;
});

describe("selectAll", () => {
  it("a 416 after a full page ends the read with the rows so far", async () => {
    const page = Array.from({ length: 1000 }, (_, index) => ({ id: index }));
    answers.push(
      { data: page, error: null, status: 200 },
      {
        data: null,
        error: { message: "Requested range not satisfiable" },
        status: 416,
      },
    );
    const { selectAll } = await import("./readonly-client");
    const rows = await selectAll("cafes", ["id"], [], connection);
    expect(rows).toHaveLength(1000);
  });

  // UX round 1: a wrong or unreachable SUPABASE_URL. postgrest-js resolves a
  // failed fetch as status 0 with the cause and its stack in `details`.
  it("an unreachable SUPABASE_URL is one plain line: no duplicate, no stack, no key", async () => {
    answers.push({
      data: null,
      error: {
        message: "TypeError: fetch failed",
        details:
          "TypeError: fetch failed\n\nCaused by: Error: connect ECONNREFUSED " +
          "127.0.0.1:3999 (ECONNREFUSED)\nError: connect ECONNREFUSED " +
          "127.0.0.1:3999\n    at TCPConnectWrap.afterConnect [as oncomplete] " +
          "(node:net:1611:16)",
        hint: "",
        code: "",
      },
      status: 0,
    });
    const { selectAll } = await import("./readonly-client");
    const { DataSourceError } = await import("./source");
    const error = await selectAll("cafes", ["id"], [], {
      url: "http://127.0.0.1:3999",
      key: "unit-test-key",
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DataSourceError);
    const message = (error as Error).message;
    expect(message).toContain(
      "Could not reach SUPABASE_URL (http://127.0.0.1:3999)",
    );
    expect(message).toContain("connection refused");
    expect(message).toContain("web/.env.local");
    expect(message).not.toContain("\n");
    expect(message).not.toMatch(/ at |TCPConnectWrap|HTTP 0/);
    expect(message.match(/fetch failed/g) ?? []).toHaveLength(0);
    expect(message).not.toContain("unit-test-key");
  });

  it("a malformed SUPABASE_URL is a DataSourceError naming the setting and the file", async () => {
    setup.createError = new Error(
      "Invalid supabaseUrl: Must be a valid HTTP or HTTPS URL.",
    );
    const { selectAll } = await import("./readonly-client");
    const { DataSourceError } = await import("./source");
    const error = await selectAll("cafes", ["id"], [], {
      url: "not a url",
      key: "unit-test-key",
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DataSourceError);
    const message = (error as Error).message;
    expect(message).toContain("SUPABASE_URL");
    expect(message).toContain("web/.env.local");
    expect(message).not.toContain("unit-test-key");
  });

  it("a 416 on the first page is an error, not an empty table", async () => {
    answers.push({
      data: null,
      error: { message: "Requested range not satisfiable" },
      status: 416,
    });
    const { selectAll } = await import("./readonly-client");
    const { DataSourceError } = await import("./source");
    const error = await selectAll("cafes", ["id"], [], connection).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(DataSourceError);
    expect((error as Error).message).toContain("416");
  });
});
