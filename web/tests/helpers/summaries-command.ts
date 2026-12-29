// Task 364: runs `npm run summaries` for real, and a local stand-in for the
// database's REST API. Test-only, 127.0.0.1 only.
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, symlinkSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { DB_COLUMNS, type Row, type Tables } from "./fake-supabase";
import { webRoot } from "./repo";

const NOT_COPIED = new Set(["node_modules", ".next", "design", "coverage"]);

/**
 * A copy of web/ without any .env file, so that a developer's own
 * web/.env.local can neither change a result nor be overwritten.
 */
export function copyOfWeb(): string {
  const copy = path.join(mkdtempSync(path.join(tmpdir(), "summaries-")), "web");
  cpSync(webRoot, copy, {
    recursive: true,
    filter: (file) => {
      const [top = ""] = path.relative(webRoot, file).split(path.sep);
      return !NOT_COPIED.has(top) && !top.startsWith(".env");
    },
  });
  symlinkSync(
    path.join(webRoot, "node_modules"),
    path.join(copy, "node_modules"),
  );
  return copy;
}

export interface Ran {
  code: number | null;
  stdout: string;
  /** stdout and stderr together. */
  all: string;
}

/** Runs the npm script with only these settings: nothing else is inherited. */
export function runSummaries(
  web: string,
  settings: Record<string, string>,
): Promise<Ran> {
  const env: Record<string, string> = {
    npm_config_update_notifier: "false",
    ...settings,
  };
  for (const name of ["PATH", "HOME", "TMPDIR"]) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return new Promise((resolve, reject) => {
    const child = spawn("npm", ["--prefix", web, "run", "summaries"], {
      cwd: tmpdir(),
      // The real NODE_ENV type wants a value; the command must not need one.
      env: env as NodeJS.ProcessEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let all = "";
    child.stdout.setEncoding("utf8").on("data", (part: string) => {
      stdout += part;
      all += part;
    });
    child.stderr.setEncoding("utf8").on("data", (part: string) => {
      all += part;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, all }));
  });
}

export interface StandIn {
  url: string;
  /** "GET cafes", one per request. */
  requests: string[];
  close(): Promise<void>;
}

/** Answers `GET /rest/v1/<table>` as PostgREST does, for these tables. */
export async function standInDatabase(
  tables: Tables,
  refuse?: (request: http.IncomingMessage) => string | null,
): Promise<StandIn> {
  const requests: string[] = [];
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const table = url.pathname.replace("/rest/v1/", "");
    requests.push(`${request.method} ${table}`);
    const answer = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    const refusal = refuse?.(request);
    if (refusal) return answer(401, { message: refusal });
    const known = DB_COLUMNS[table as keyof typeof DB_COLUMNS] as
      readonly string[] | undefined;
    if (request.method !== "GET" || known === undefined) {
      return answer(404, { message: `no such table: ${table}` });
    }
    const columns = (url.searchParams.get("select") ?? "").split(",");
    const unknown = columns.find((column) => !known.includes(column));
    if (unknown !== undefined) {
      return answer(400, { message: `no such column: ${unknown}` });
    }
    let rows: Row[] = [...(tables[table] ?? [])].sort(
      (a, b) => Number(a.id) - Number(b.id),
    );
    for (const column of known) {
      const filter = url.searchParams.get(column);
      if (filter === null) continue;
      const wantsNull = filter === "is.null";
      if (!wantsNull && filter !== "not.is.null") {
        return answer(400, { message: `unexpected filter: ${filter}` });
      }
      rows = rows.filter(
        (row) => ((row[column] ?? null) === null) === wantsNull,
      );
    }
    const from = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? 1000);
    answer(
      200,
      rows
        .slice(from, from + Math.min(limit, 1000))
        .map((row) =>
          Object.fromEntries(columns.map((name) => [name, row[name] ?? null])),
        ),
    );
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
