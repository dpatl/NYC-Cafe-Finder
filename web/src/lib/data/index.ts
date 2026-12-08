import "server-only";
// The one way pages get data: `await getDataset()`. Server side only.
import { assertNotEmpty } from "./empty";
import { fixtureSource } from "./fixture-source";
import { DataSourceError, type DataSource } from "./source";
import type { Dataset } from "./types";

/** Picks the source named by CAFE_DATA_SOURCE; unset or empty means fixture. */
function chooseSource(): DataSource {
  const setting = (process.env.CAFE_DATA_SOURCE ?? "").trim();
  if (setting === "" || setting === "fixture") return fixtureSource;
  if (setting === "supabase") {
    throw new DataSourceError(
      'CAFE_DATA_SOURCE is "supabase": live source not built yet. Set it ' +
        'to "fixture", or leave it empty, to read the committed snapshot.',
    );
  }
  throw new DataSourceError(
    `CAFE_DATA_SOURCE is ${JSON.stringify(setting)}, which is not a known ` +
      'source. Use "fixture" or "supabase", or leave it empty for the fixture.',
  );
}

async function load(): Promise<Dataset> {
  const dataset = await chooseSource().load();
  assertNotEmpty(dataset);
  return dataset;
}

let memo: Promise<Dataset> | undefined;

/**
 * The dataset the whole app works on, loaded once per server process. A
 * failed load is not kept, so the next call tries again.
 */
export function getDataset(): Promise<Dataset> {
  if (memo === undefined) {
    const attempt = load();
    memo = attempt;
    attempt.catch(() => {
      if (memo === attempt) memo = undefined;
    });
  }
  return memo;
}
