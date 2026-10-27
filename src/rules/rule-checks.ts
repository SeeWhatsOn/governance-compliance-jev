import type { z } from "zod";
import type { Thresholds } from "./rule-set.ts";

// The checks a set of rules must pass beyond its shape. The engine and the rules file both run
// them, so a file the settings screen accepts is never one the engine refuses.

/** The message for thresholds whose review score is above their block score. */
export const reviewAboveBlockMessage = "review must not be above block";

/** True when a rule's Review threshold is not above its Block threshold. */
export function reviewNotAboveBlock(thresholds: Thresholds): boolean {
  return thresholds.review <= thresholds.block;
}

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
