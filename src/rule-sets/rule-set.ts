import type { JsonObject } from "./json-object.ts";

// The Jev rule shape: one Clef question per rule plus the scores that turn its answer into an outcome.
// Shared by the converter, the store and the decision flow.

/** Scores at or above which a rule gives Block or Review. Below `review` it gives Approve. */
export type Thresholds = { block: number; review: number };

/** The thresholds every converted rule starts with. */
export const defaultThresholds: Thresholds = { block: 0.8, review: 0.5 };

/** One Jev rule: a question Clef scores 0 to 1 for an action, and the thresholds for that score. */
export type JevRule = {
  /** The Gemara assessment requirement id; also the Clef question id. */
  id: string;
  controlId: string;
  question: string;
  thresholds: Thresholds;
};

/** A requirement the policy marks Manual: kept for reference, never sent to Clef. */
export type ManualRequirement = { id: string; controlId: string; text: string };

/** A saved set of Jev rules under its UUID, with the Gemara it was converted from. Never changes once saved. */
export type RuleSet = {
  id: string;
  name: string;
  createdAt: string;
  /** Email of the caller whose API key uploaded it. */
  createdBy: string;
  rules: JevRule[];
  manual: ManualRequirement[];
  gemara: JsonObject[];
};
