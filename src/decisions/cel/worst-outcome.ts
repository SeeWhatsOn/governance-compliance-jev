import type { RequirementResult } from "../../rule-bundles/rule-bundle.ts";

/** Engine outcome sent back to Sail (docs/spec.md "Outcomes"). */
export type Outcome = "Approve" | "Review" | "Block";

const outcomeFor: Record<RequirementResult, Outcome> = {
  Passed: "Approve",
  "Not Applicable": "Approve",
  "Needs Review": "Review",
  Failed: "Block",
};

const severity: Record<Outcome, number> = { Approve: 0, Review: 1, Block: 2 };

/** Combines requirement results into one outcome: Block over Review over Approve. */
export function worstOutcome(results: readonly RequirementResult[]): Outcome {
  // No results gives Approve; routing (not aggregation) decides when "nothing matched" should be Review.
  let worst: Outcome = "Approve";
  for (const result of results) {
    const outcome = outcomeFor[result];
    if (severity[outcome] > severity[worst]) worst = outcome;
  }
  return worst;
}
