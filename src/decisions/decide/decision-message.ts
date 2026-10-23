import { shortRequirementId } from "../../rule-bundles/rule-bundle.ts";
import type { Outcome } from "../cel/worst-outcome.ts";
import { clefFailureText } from "../clef/clef.ts";
import type { Route } from "../routing/route-activity.ts";
import { describeActivity, type ActivityRequest } from "./activity-request.ts";
import type { RequirementOutcome, ReviewCause, RuleOutcome } from "./evaluate-matches.ts";

// Review reasons name the control, the requirement and the cause in plain words; raw CEL errors stay in
// the evaluation log's assessment messages.

/** The short human message for a decision: which controls blocked or need review, and why. */
export function decisionMessage(
  outcome: Outcome,
  activity: ActivityRequest,
  route: Route,
  outcomes: readonly RuleOutcome[],
): string {
  if (!route.known) return `Needs review: ${lowerFirst(route.reason)}`;

  if (outcome === "Block") {
    const blocking = outcomes.filter(({ requirements }) =>
      requirements.some((r) => r.result === "Failed"),
    );
    return `Blocked by ${blocking.map(({ rule }) => rule.controlId).join(", ")}.`;
  }
  if (outcome === "Review") {
    const reasons = outcomes.flatMap(({ rule, requirements }) =>
      requirements
        .filter((r) => r.result === "Needs Review")
        .map((r) => reviewReason(rule, r, activity)),
    );
    return `Needs review: ${reasons.join("; ")}.`;
  }
  if (outcomes.length === 0)
    return `Approved: no live control governs ${describeActivity(activity)}.`;
  return `Approved: ${outcomes.map(({ rule }) => rule.controlId).join(", ")} passed or did not apply.`;
}

// One requirement's reason for review, e.g. "apa-ctl-006-execute-prohibit (ar02) could not be evaluated: no Clef score".
function reviewReason(
  rule: RuleOutcome["rule"],
  requirement: RequirementOutcome,
  activity: ActivityRequest,
): string {
  const where = `${rule.controlId} (${shortRequirementId(requirement.requirementId)})`;
  const cause = requirement.review?.cause;
  if (cause === undefined) return `${where} flagged ${describeActivity(activity)}`;
  if (cause === "routed-only")
    return `${where} was chosen only by Clef's routing guess, which cannot approve on its own`;
  return `${where} could not be evaluated: ${notEvaluatedText[cause]}`;
}

const notEvaluatedText: Record<Exclude<ReviewCause, "routed-only">, string> = {
  "clef-timeout": clefFailureText("timeout"),
  "clef-unavailable": clefFailureText("unavailable"),
  "no-clef-score": "no Clef score",
  "missing-input": "an input it needs is missing",
  "rule-failed": "its rule failed to run",
};

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}
