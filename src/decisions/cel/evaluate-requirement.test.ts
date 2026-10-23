import { describe, expect, test } from "bun:test";
import { evaluateRequirement } from "./evaluate-requirement.ts";
import { apaRule006Bundle } from "./apa-rule-006-bundle.ts";
import type { RuleBundle } from "../../rule-bundles/rule-bundle.ts";

describe("evaluateRequirement", () => {
  test("agent raising a blocked intent gives Failed", () => {
    const outcome = evaluateRequirement(apaRule006Bundle, "apa-ctl-006-execute-prohibit.ar01", {
      "actor.type": "agent",
      "intent.name": "demo.SubmitOrders",
    });
    expect(outcome).toEqual({ ok: true, result: "Failed" });
  });

  test("reads policy thresholds to give Needs Review", () => {
    const outcome = evaluateRequirement(apaRule006Bundle, "apa-ctl-006-execute-prohibit.ar02", {
      "actor.type": "agent",
      "facts.trade_instruction": 0.5,
    });
    expect(outcome).toEqual({ ok: true, result: "Needs Review" });
  });

  test("an expression that returns something other than a result is an error", () => {
    const outcome = evaluateRequirement(withExpression("'Approve'"), "r1", {});
    expect(outcome).toEqual({
      ok: false,
      kind: "failed",
      error: "r1: expression must return Passed, Needs Review, Failed, Not Applicable",
    });
  });

  test("an unknown requirement is an error", () => {
    const outcome = evaluateRequirement(apaRule006Bundle, "nope", {});
    expect(outcome).toEqual({
      ok: false,
      kind: "failed",
      error: 'Bundle apa-rule-006 has no requirement "nope"',
    });
  });

  test("a syntax error is reported, not thrown", () => {
    const outcome = evaluateRequirement(withExpression("actor.type = 'agent'"), "r1", {});
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error).toStartWith("r1: ");
  });

  test("an undeclared name fails even when a short-circuit would skip it", () => {
    const expression = "actor.type != 'agent' || actor.role == 'x' ? 'Not Applicable' : 'Failed'";
    const outcome = evaluateRequirement(withExpression(expression), "r1", {
      "actor.type": "human",
    });
    expect(outcome).toEqual({
      ok: false,
      kind: "failed",
      error: 'r1: undeclared variable "actor.role"',
    });
  });

  test("a declared input that is missing is a missing-input error", () => {
    const outcome = evaluateRequirement(apaRule006Bundle, "apa-ctl-006-execute-prohibit.ar01", {
      "actor.type": "agent",
    });
    expect(outcome).toEqual({
      ok: false,
      kind: "missing-input",
      error: "apa-ctl-006-execute-prohibit.ar01: unresolved attribute",
    });
  });
});

function withExpression(expression: string): RuleBundle {
  return { ...apaRule006Bundle, requirements: { r1: { uses_clef: false, expression } }, tests: [] };
}
