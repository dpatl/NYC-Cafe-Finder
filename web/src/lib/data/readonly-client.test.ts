// @vitest-environment node
//
// Task 112: when a table holds an exact multiple of 1,000 rows, the next page
// starts past the end and PostgREST may answer 416 (range not satisfiable)
// instead of 200 with no rows. `selectAll` treats that as an empty last page.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const answers = vi.hoisted(() => [] as unknown[]);

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: () => {
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "is", "not", "eq", "order", "range"])
        builder[method] = () => builder;
      builder.then = (resolve: (value: unknown) => unknown) =>
        Promise.resolve(answers.shift()).then(resolve);
      return builder;
    },
  }),
}));

const connection = { url: "http://127.0.0.1:54321", key: "unit-test-key" };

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
});
