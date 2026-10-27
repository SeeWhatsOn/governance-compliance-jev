import type { JevRule, Thresholds } from "../rules/rule-set.ts";
import type { DecideRequest } from "./decide-request.ts";
import { clefFailureText, type Clef, type ClefAnswer, type ClefFailure } from "./clef/clef.ts";
import type { Outcome } from "./outcome.ts";

/** Everything a decision talks to outside its own code. Tests swap these for fakes. */
export type DecideDeps = {
  /** Scores each rule's question for an action; the fake in tests, Workers AI in production. */
  clef: Clef;
  /** Writes one decision line; `console.log` (stdout) in production, silent in tests. */
  log: (line: string) => void;
};

/** One rule's score and the outcome its thresholds gave; `score` is null when Clef gave none. */
export type RuleResult = {
  ruleId: string;
  controlId: string;
  score: number | null;
  outcome: Outcome;
};

/** One decision, as `POST /decide` returns it and writes it to stdout. */
export type Decision = {
  decisionId: string;
  /** `sha256:<hex>` of the rules the request sent, so the log shows which rules ran. */
  rulesHash: string;
  outcome: Outcome;
  /** Short human reason, e.g. "Blocked by apa-ctl-006-execute-prohibit.ar01 (score 0.94)." */
  message: string;
  correlationId: string;
  decidedAt: string;
  clef: { model: string; status: "answered" | ClefFailure; detail?: string };
  rules: RuleResult[];
};

// Higher is worse: the worst rule decides, in code, never the model.
const severity: Record<Outcome, number> = { Allow: 0, Review: 1, Block: 2 };

function outcomeFor(score: number | null, thresholds: Thresholds): Outcome {
  if (score === null) return "Review";
  if (score >= thresholds.block) return "Block";
  if (score >= thresholds.review) return "Review";
  return "Allow";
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
  const outcome = worst?.outcome ?? "Allow";
  return { outcome, message: messageFor(worst, answer, results), rules: results };
}

function messageFor(
  worst: RuleResult | undefined,
  answer: ClefAnswer,
  results: RuleResult[],
): string {
  if (!answer.ok) return `Review: ${clefFailureText(answer.reason)}.`;
  if (!worst || worst.outcome === "Allow") return "Allowed: no rule fired.";
  if (worst.score === null) {
    const missing = results.filter((r) => r.score === null).map((r) => r.ruleId);
    return `Review: Clef gave no score for ${missing.join(", ")}.`;
  }
  const label = worst.outcome === "Block" ? "Blocked by" : "Review:";
  return `${label} ${worst.ruleId} (score ${worst.score.toFixed(2)}).`;
}

/** Asks Clef every rule's question about one activity, decides, and writes the decision to stdout. */
export async function decideActivity(
  { rules, rulesHash, activity }: DecideRequest,
  deps: DecideDeps,
): Promise<Decision> {
  const decidedAt = new Date().toISOString();
  // Clef reads the action itself; the correlation id is the caller's bookkeeping, not part of it.
  const { correlationId, ...state } = activity;
  const answer = await deps.clef.ask({
    state,
    questions: rules.map((rule) => ({ id: rule.id, text: rule.question })),
  });
  const decision: Decision = {
    decisionId: `dec-${Bun.randomUUIDv7()}`,
    rulesHash,
    correlationId,
    decidedAt,
    clef: answer.ok
      ? { model: answer.model, status: "answered" }
      : { model: deps.clef.model, status: answer.reason, detail: answer.detail },
    ...scoreDecision(rules, answer),
  };
  // The engine keeps nothing: one JSON line on stdout per decision is the record, for the host's log
  // collector to keep.
  deps.log(JSON.stringify(decision));
  return decision;
}
