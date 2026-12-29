// Lets a script run plain `node` over the app's own TypeScript (task 364): the
// library files use extensionless imports, the `@/` alias, JSON imports and
// `server-only`, which Node cannot load by itself. Vite, already installed,
// does the loading with the `react-server` condition, under which
// `server-only` is empty. No server listens and no file is written.
//
//   const data = await withModules((load) => load("src/lib/public/data.ts"));
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, defaultServerConditions } from "vite";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Runs `run(load)` and returns its result. `load(file)` imports one module by
 * its path from web/. Everything is closed afterwards, also on failure.
 * @template T
 * @param {(load: (file: string) => Promise<Record<string, any>>) => Promise<T>} run
 * @returns {Promise<T>}
 */
export async function withModules(run) {
  const server = await createServer({
    configFile: false,
    envDir: false,
    root: WEB,
    appType: "custom",
    // A failed load rejects, and the caller says why.
    logLevel: "silent",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: { "@": path.join(WEB, "src") } },
    ssr: {
      noExternal: ["server-only"],
      resolve: { conditions: ["react-server", ...defaultServerConditions] },
    },
  });
  try {
    return await run((file) => server.ssrLoadModule(path.join(WEB, file)));
  } finally {
    await server.close();
  }
}
