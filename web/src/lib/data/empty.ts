import { DataSourceError } from "./source";
import type { Dataset } from "./types";

/**
 * Refuses a dataset with no cafes. Every table has row-level security on and
 * no policies, so a wrong key reads zero rows without any error; without this
 * check the viewer would show an empty app. Goes by the rows, not `meta`.
 */
export function assertNotEmpty(dataset: Dataset): void {
  if (dataset.cafes.length > 0) return;
  throw new DataSourceError(
    "The data source returned no cafes. The most likely cause is the key: " +
      "the tables have row-level security turned on with no policies, so a " +
      "publishable (anon) key reads zero rows and reports no error. Use a " +
      "server-side key that is allowed to read the tables, or set " +
      'CAFE_DATA_SOURCE to "fixture" to read the committed snapshot.',
  );
}
