// The committed snapshot as a data source. Server side only: client code must
// not import this file (it would ship the whole snapshot to the browser).
import rawFixture from "../../../fixtures/dataset.json";
import { datasetSchema } from "./schema";
import type { DataSource } from "./source";

export const fixtureSource: DataSource = {
  name: "fixture",
  async load() {
    return datasetSchema.parse(rawFixture as unknown);
  },
};
