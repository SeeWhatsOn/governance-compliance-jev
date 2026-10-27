import type { EngineConfig } from "../engine/engine-config.ts";
import type { EngineDeps } from "../engine/engine-deps.ts";
import type { JevRule, RuleSet, Thresholds } from "../rule-sets/rule-set.ts";
import type { ActivityRequest } from "./activity-request.ts";
import { clefFailureText, type ClefAnswer, type ClefFailure } from "./clef/clef.ts";

/** What a decision tells the middleware to do with the action. */
export type Outcome = "Approve" | "Review" | "Block";

/** One rule's score and the outcome its thresholds gave; `score` is null when Clef gave none. */
export type RuleResult = {
  ruleId: string;
  controlId: string;
  score: number | null;
  outcome: Outcome;
};

/** One decision, as `POST /rule-sets/{ruleSetId}/decide` returns it and the decision log keeps it. */
export type Decision = {
  decisionId: string;
  engineId: string;
  ruleSetId: string;
  outcome: Outcome;
  /** Short human reason, e.g. "Blocked by apa-ctl-006-execute-prohibit.ar01 (score 0.94)." */
  message: string;
  correlationId: string;
  decidedAt: string;
  clef: { model: string; status: "answered" | ClefFailure; detail?: string };
  rules: RuleResult[];
};

// Higher is worse: the worst rule decides, in code, never the model.
const severity: Record<Outcome, number> = { Approve: 0, Review: 1, Block: 2 };

function outcomeFor(score: number | null, thresholds: Thresholds): Outcome {
  if (score === null) return "Review";
  if (score >= thresholds.block) return "Block";
  if (score >= thresholds.review) return "Review";
  return "Approve";
}

/** Applies each rule's thresholds to Clef's scores and picks the worst outcome, with a message naming why. */
export function scoreDecision(
  rules: readonly JevRule[],
  answer: ClefAnswer,
): { outcome: Outcome; message: string; rules: RuleResult[] } {
  const results = rules.map((rule): RuleResult => {
    const score = answer.ok ? (answer.scores[rule.id] ?? null) : null;
    return {
      ruleId: rule.id,
      controlId: rule.controlId,
      score,
      outcome: outcomeFor(score, rule.thresholds),
    };
  });
  // Worst outcome first; among equals the highest score, so the message names the rule closest to firing.
  const worst = results.toSorted(
    (a, b) => severity[b.outcome] - severity[a.outcome] || (b.score ?? 1) - (a.score ?? 1),
  )[0];
  const outcome = worst?.outcome ?? "Approve";
  return { outcome, message: messageFor(worst, answer, results), rules: results };
}

function messageFor(
  worst: RuleResult | undefined,
  answer: ClefAnswer,
  results: RuleResult[],
): string {
  if (!answer.ok) return `Review: ${clefFailureText(answer.reason)}.`;
  if (!worst || worst.outcome === "Approve") return "Approved: no rule fired.";
  if (worst.score === null) {
    const missing = results.filter((r) => r.score === null).map((r) => r.ruleId);
    return `Review: Clef gave no score for ${missing.join(", ")}.`;
  }
  const label = worst.outcome === "Block" ? "Blocked by" : "Review:";
  return `${label} ${worst.ruleId} (score ${worst.score.toFixed(2)}).`;
}

/** Asks Clef every question in the rule set about one activity, decides, and logs the decision. */
export async function decideActivity(
  ruleSet: RuleSet,
  activity: ActivityRequest,
  config: EngineConfig,
  deps: EngineDeps,
): Promise<Decision> {
  const decidedAt = new Date().toISOString();
  // Clef reads the action itself; the correlation id is the caller's bookkeeping, not part of it.
  const { correlationId, ...state } = activity;
  const answer = await deps.clef.ask({
    state,
    questions: ruleSet.rules.map((rule) => ({ id: rule.id, text: rule.question })),
  });
  const decision: Decision = {
    decisionId: `dec-${Bun.randomUUIDv7()}`,
    engineId: config.engineId,
    ruleSetId: ruleSet.id,
    correlationId,
    decidedAt,
    clef: answer.ok
      ? { model: answer.model, status: "answered" }
      : { model: deps.clef.model, status: answer.reason, detail: answer.detail },
    ...scoreDecision(ruleSet.rules, answer),
  };
  deps.decisionLog.save(decision);
  return decision;
}
