// What a data source is, and the one error the data layer raises. Safe to
// import from client code: no server-only or Node modules here.
import type { Dataset } from "./types";

export interface DataSource {
  name: "fixture" | "supabase";
  load(): Promise<Dataset>;
}

/**
 * A problem with where the data comes from (a bad setting, an empty read).
 * Its message is written for the owner and is shown as is by the error page.
 * The page recognises it by `name`, because an error thrown on the server
 * reaches the browser as a copy that is no longer an instance of this class.
 */
export class DataSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DataSourceError";
  }
}
