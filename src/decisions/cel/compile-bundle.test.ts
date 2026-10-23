import { describe, expect, test } from "bun:test";
import { apaRule006Bundle } from "./apa-rule-006-bundle.ts";
import { compileBundle } from "./compile-bundle.ts";
import type { RuleBundle } from "../../rule-bundles/rule-bundle.ts";

describe("compileBundle", () => {
  test("apa-rule-006 compiles with no errors", () => {
    expect(compileBundle(apaRule006Bundle)).toEqual([]);
  });

  test("an undeclared variable fails to compile, even behind a short-circuit", () => {
    const bundle = withExpression(
      "actor.type != 'agent' || actor.role == 'x' ? 'Passed' : 'Failed'",
    );
    expect(compileBundle(bundle)).toEqual([
      { requirementId: "r1", error: 'r1: undeclared variable "actor.role"' },
    ]);
  });

  test("a policy key the bundle does not define fails to compile", () => {
    const bundle = withExpression("intent.name in policy.allowed_intents ? 'Passed' : 'Failed'");
    expect(compileBundle(bundle)).toEqual([
      { requirementId: "r1", error: 'r1: undeclared variable "policy.allowed_intents"' },
    ]);
  });

  test("macro variables are not treated as undeclared", () => {
    const bundle = withExpression(
      "policy.order_intents.exists(i, i == intent.name) ? 'Failed' : 'Passed'",
    );
    expect(compileBundle(bundle)).toEqual([]);
  });

  test("a syntax error fails to compile", () => {
    const [failure] = compileBundle(withExpression("actor.type = 'agent'"));
    expect(failure?.requirementId).toBe("r1");
    expect(failure?.error).toContain("expecting");
  });
});

function withExpression(expression: string): RuleBundle {
  return { ...apaRule006Bundle, requirements: { r1: { uses_clef: false, expression } }, tests: [] };
}
