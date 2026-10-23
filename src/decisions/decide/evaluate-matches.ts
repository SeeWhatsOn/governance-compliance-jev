import type { RequirementResult } from "../../rule-bundles/rule-bundle.ts";
import { evaluateRequirement, type Evaluation } from "../cel/evaluate-requirement.ts";
import type { LiveRule } from "../routing/live-rules.ts";
import type { RoutedBy, RouteMatch } from "../routing/route-activity.ts";
import type { ActivityRequest } from "./activity-request.ts";
import type { ActorType } from "./actor-type.ts";
import type { ClefEvidence, ClefReading, ClefReadings } from "./ask-clef.ts";
import { celInputFor } from "./cel-input.ts";

/** Why a requirement was forced to Needs Review rather than taking the result CEL gave. */
export type ReviewCause =
  | "clef-timeout"
  | "clef-unavailable"
  | "no-clef-score"
  | "missing-input"
  | "rule-failed"
  /** CEL gave Passed or Not Applicable, but only Clef's routing guess chose this rule. */
  | "routed-only";

/** One requirement's result; `review` says why it was forced to Needs Review, with the detail for the log. */
export type RequirementOutcome = {
  requirementId: string;
  result: RequirementResult;
  review?: { cause: ReviewCause; detail: string };
  start: string;
  end: string;
  /** What Clef said, for a Clef-backed requirement. */
  clef?: ClefEvidence;
};

/** One matched bundle and the results of its applicable requirements. */
export type RuleOutcome = { rule: LiveRule; requirements: RequirementOutcome[] };

// Never throws: an evaluation error, Clef down, a missing score or a rule chosen only by Clef's routing guess
// is Needs Review, never Approve.

/** Runs every matched requirement through CEL, with its Clef scores as `facts`. */
export function evaluateMatches(
  matches: readonly RouteMatch[],
  activity: ActivityRequest,
  actorType: ActorType,
  clef: ClefReadings | null,
  routedBy: RoutedBy,
): RuleOutcome[] {
  return matches.map(({ rule, requirementIds }) => {
    const { bundle } = rule.stored;
    const requirements = requirementIds.map((requirementId): RequirementOutcome => {
      const reading = clef?.readingFor(bundle.id, requirementId);
      const withClef = reading ? { clef: reading.evidence } : {};
      const start = new Date().toISOString();
      const input = celInputFor(bundle.declarations, activity, actorType, reading?.facts ?? {});
      const evaluation = evaluateRequirement(bundle, requirementId, input);
      const end = new Date().toISOString();
      const review = reviewFor(evaluation, reading, rule, requirementId, routedBy);
      const result = review ? "Needs Review" : evaluation.ok ? evaluation.result : "Needs Review";
      return { requirementId, result, ...(review ? { review } : {}), start, end, ...withClef };
    });
    return { rule, requirements };
  });
}

// Undefined when CEL's own result stands.
function reviewFor(
  evaluation: Evaluation,
  reading: ClefReading | undefined,
  rule: LiveRule,
  requirementId: string,
  routedBy: RoutedBy,
): RequirementOutcome["review"] {
  if (evaluation.ok) {
    // With scores missing, CEL reports the missing fact. A result that did not need it (Failed, or Not
    // Applicable for a human) stands; Passed does not, so Clef down can never lead to Approve.
    if (reading?.problem && evaluation.result === "Passed")
      return { cause: clefCause(reading), detail: reading.problem };
    // A routing guess only chooses which rules apply (spec "Routing"); with no Clef score behind the
    // result, Passed or Not Applicable would be the guess approving on its own.
    if (
      routedBy === "clef" &&
      !reading &&
      evaluation.result !== "Failed" &&
      evaluation.result !== "Needs Review"
    ) {
      return {
        cause: "routed-only",
        detail: `the rule gave ${evaluation.result}, but only Clef's routing guess chose it`,
      };
    }
    return undefined;
  }
  const detail = [reading?.problem, evaluation.error].filter((e) => e !== undefined).join("; ");
  if (reading?.problem) return { cause: clefCause(reading), detail };
  if (evaluation.kind === "failed") return { cause: "rule-failed", detail };
  // CEL's missing input on a Clef-backed requirement is a Clef score (facts.*).
  const usesClef = rule.stored.bundle.requirements[requirementId]?.uses_clef === true;
  return { cause: usesClef ? "no-clef-score" : "missing-input", detail };
}

function clefCause({ evidence }: ClefReading): ReviewCause {
  if (evidence.status === "answered") return "no-clef-score";
  return evidence.status === "timeout" ? "clef-timeout" : "clef-unavailable";
}
