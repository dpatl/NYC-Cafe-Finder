// How many cafes get a summary line (task 364), then the "Longer summaries"
// section (task 382). Reads only, writes no file.
//
//   npm --prefix web run summaries
//
// Settings come from the environment, else from web/.env.local. Exits 1 when
// under 90% of the cafes with a descriptive fact have a line, when the longer
// summaries have a gap, or on a failure.
// No key or project URL is ever printed.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { withModules } from "./load-modules.mjs";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Variables already in the environment win over the file's. */
function readEnvFile() {
  try {
    process.loadEnvFile(path.join(WEB, ".env.local"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

/** `text` without the keys, the project URL or its host, however written. */
function scrub(text) {
  const hidden = [];
  for (const name of ["SUPABASE_ANON_KEY", "SUPABASE_SERVER_KEY"]) {
    hidden.push([(process.env[name] ?? "").trim(), "[key]"]);
  }
  const url = (process.env.SUPABASE_URL ?? "").trim();
  const forms = [url, url.replace(/\/+$/, "")];
  if (URL.canParse(url)) {
    const { host, hostname } = new URL(url);
    forms.push(host, hostname);
  } else {
    // Not a URL, for example quoted twice: hide what looks like its host.
    forms.push(/:\/\/([^\s/?#"'\\]+)/.exec(url)?.[1] ?? "");
  }
  // Longest first, so a whole URL goes before the host inside it.
  forms.sort((a, b) => b.length - a.length);
  hidden.push(...forms.map((form) => [form, "[project URL]"]));
  return hidden.reduce((out, [value, mask]) => {
    // A few characters identify nothing and would garble the text.
    if (value.length < 4) return out;
    // An error message may quote the value as JSON, which escapes it.
    const escaped = JSON.stringify(value).slice(1, -1);
    return out.replaceAll(escaped, mask).replaceAll(value, mask);
  }, text);
}

async function main() {
  readEnvFile();
  const { text, exitCode } = await withModules(async (load) => {
    const { getPublicDataset } = await load("src/lib/public/data.ts");
    const { longerSummaries, summaryCoverage, summaryReport } = await load(
      "src/lib/public/summary-coverage.ts",
    );
    const data = await getPublicDataset();
    // The read succeeded, so the setting is empty, "fixture" or "supabase".
    const live = (process.env.CAFE_DATA_SOURCE ?? "").trim() === "supabase";
    const lines = summaryReport(summaryCoverage(data), {
      source: live ? "live" : "fixture",
      time: new Date(),
    });
    const longer = longerSummaries(data);
    return {
      text: `${lines.text}\n\n${longer.text}`,
      exitCode: Math.max(lines.exitCode, longer.exitCode),
    };
  });
  console.log(scrub(text));
  process.exitCode = exitCode;
}

main().catch((error) => {
  const why = error instanceof Error ? error.message : String(error);
  console.error(scrub(`summaries: ${why}`));
  process.exitCode = 1;
});
