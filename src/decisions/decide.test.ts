import { expect, test } from "bun:test";
import type { JevRule } from "../rule-sets/rule-set.ts";
import { scoreDecision } from "./decide.ts";

function rule(id: string): JevRule {
  return { id, controlId: "ctl", question: `${id}?`, thresholds: { block: 0.8, review: 0.5 } };
}

const rules = [rule("orders"), rule("chat")];

function answered(scores: Record<string, number>) {
  return { ok: true as const, model: "clef-fake", scores };
}

test("scores under every review threshold approve", () => {
  const result = scoreDecision(rules, answered({ orders: 0.1, chat: 0.49 }));

  expect(result.outcome).toBe("Approve");
  expect(result.message).toBe("Approved: no rule fired.");
  expect(result.rules).toEqual([
    { ruleId: "orders", controlId: "ctl", score: 0.1, outcome: "Approve" },
    { ruleId: "chat", controlId: "ctl", score: 0.49, outcome: "Approve" },
  ]);
});

test("the worst result wins and the message names the rule and its score", () => {
  const result = scoreDecision(rules, answered({ orders: 0.94, chat: 0.6 }));

  expect(result.outcome).toBe("Block");
  expect(result.message).toBe("Blocked by orders (score 0.94).");
  expect(result.rules.map((r) => r.outcome)).toEqual(["Block", "Review"]);
});

test("a score at a threshold counts as reaching it", () => {
  expect(scoreDecision(rules, answered({ orders: 0.5, chat: 0 })).outcome).toBe("Review");
  expect(scoreDecision(rules, answered({ orders: 0.8, chat: 0 })).outcome).toBe("Block");
});

test("between two rules with the same result, the higher score is named", () => {
  const result = scoreDecision(rules, answered({ orders: 0.55, chat: 0.7 }));

  expect(result.message).toBe("Review: chat (score 0.70).");
});

test("a rule Clef gave no score for goes to Review, never Approve", () => {
  const result = scoreDecision(rules, answered({ orders: 0.1 }));

  expect(result.outcome).toBe("Review");
  expect(result.message).toBe("Review: Clef gave no score for chat.");
  expect(result.rules[1]).toEqual({
    ruleId: "chat",
    controlId: "ctl",
    score: null,
    outcome: "Review",
  });
});

test("a Block still wins over a missing score", () => {
  expect(scoreDecision(rules, answered({ orders: 0.9 })).outcome).toBe("Block");
});

test("Clef down means every rule goes to Review, with the reason", () => {
  const result = scoreDecision(rules, { ok: false, reason: "timeout", detail: "slow" });

  expect(result.outcome).toBe("Review");
  expect(result.message).toBe("Review: Clef timed out.");
  expect(result.rules.map((r) => r.score)).toEqual([null, null]);
});
