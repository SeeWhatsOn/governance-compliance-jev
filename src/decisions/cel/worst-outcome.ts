import type { RequirementResult } from "../../rule-bundles/rule-bundle.ts";

/** Engine outcome sent back to Sail (docs/spec.md "Outcomes"). */
export type Outcome = "Approve" | "Review" | "Block";

const outcomeFor: Record<RequirementResult, Outcome> = {
  Passed: "Approve",
  "Not Applicable": "Approve",
  "Needs Review": "Review",
  Failed: "Block",
};

const severity: Record<RequirementResult, number> = {
  "Not Applicable": 0,
  Passed: 1,
  "Needs Review": 2,
  Failed: 3,
};

/** The worst Gemara result: Failed over Needs Review over Passed over Not Applicable; none gives Not Applicable. */
export function worstResult(results: readonly RequirementResult[]): RequirementResult {
  let worst: RequirementResult = "Not Applicable";
  for (const result of results) if (severity[result] > severity[worst]) worst = result;
  return worst;
}

/** Combines requirement results into one outcome: Block over Review over Approve. */
export function worstOutcome(results: readonly RequirementResult[]): Outcome {
  // No results gives Approve; routing (not aggregation) decides when "nothing matched" should be Review.
  return outcomeFor[worstResult(results)];
}
