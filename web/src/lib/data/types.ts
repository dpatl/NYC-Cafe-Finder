// Types of the viewer's data, derived from the zod schema so the two cannot
// drift apart. See `schema.ts` for the rules behind each field.
import type { z } from "zod";
import type {
  attributeEntrySchema,
  attributeValueSchema,
  cafeSchema,
  creatorSchema,
  datasetSchema,
  documentSchema,
  matchCandidateSchema,
  matchReasonsSchema,
  matchReviewSchema,
  mentionSchema,
  metaSchema,
} from "./schema";

export type Dataset = z.infer<typeof datasetSchema>;
export type DatasetMeta = z.infer<typeof metaSchema>;
export type DatasetOrigin = DatasetMeta["origin"];
export type Cafe = z.infer<typeof cafeSchema>;
export type Mention = z.infer<typeof mentionSchema>;
export type AttributeValue = z.infer<typeof attributeValueSchema>;
export type AttributeEntry = z.infer<typeof attributeEntrySchema>;
export type MatchReasons = z.infer<typeof matchReasonsSchema>;
export type MatchCandidate = z.infer<typeof matchCandidateSchema>;
export type SourceDocument = z.infer<typeof documentSchema>;
export type Creator = z.infer<typeof creatorSchema>;
export type MatchReview = z.infer<typeof matchReviewSchema>;
