import { z } from "zod";

// The Jev rule shape: one Clef question per rule plus the scores that turn its answer into an outcome.
// The rules file and `POST /decide` both check rules with these schemas, so a file the settings
// screen accepts is never one the engine refuses.

const score = z.number().min(0).max(1);

/** Scores at or above which a rule gives Block or Review. Below `review` it gives Allow. */
export const thresholdsSchema = z
  .object({ block: score, review: score })
  .refine((thresholds) => thresholds.review <= thresholds.block, "review must not be above block");

/** Scores at or above which a rule gives Block or Review. Below `review` it gives Allow. */
export type Thresholds = z.infer<typeof thresholdsSchema>;

/** The thresholds every converted rule starts with. */
export const defaultThresholds: Thresholds = { block: 0.8, review: 0.5 };

/** One Jev rule: a question Clef scores 0 to 1 for an action, and the thresholds for that score. */
export const ruleSchema = z.object({
  // The Gemara assessment requirement id; also the Clef question id.
  id: z.string().min(1).describe("Gemara assessment requirement id"),
  controlId: z.string().min(1),
  question: z.string().min(1).describe("The question Clef scores 0 to 1"),
  thresholds: thresholdsSchema.describe("Scores at or above which the rule gives Block or Review"),
});

/** One Jev rule: a question Clef scores 0 to 1 for an action, and the thresholds for that score. */
export type JevRule = z.infer<typeof ruleSchema>;

/** Adds an issue at `[index, "id"]` for each rule whose id was already used earlier in the list. */
export function flagDuplicateRuleIds(rules: { id: string }[], ctx: z.RefinementCtx): void {
  // Rule ids are Clef question ids, so a repeat would make two rules share one score.
  const seen = new Set<string>();
  for (const [index, rule] of rules.entries()) {
    if (seen.has(rule.id)) {
      ctx.addIssue({
        code: "custom",
        path: [index, "id"],
        message: `duplicate rule id ${rule.id}`,
      });
    }
    seen.add(rule.id);
  }
}

/** A requirement the policy marks Manual: kept for reference, never sent to Clef. */
export type ManualRequirement = { id: string; controlId: string; text: string };
