import { expect, test } from "bun:test";
import catalog from "../write-rules/examples/gemara/min-ctl-006-control-catalog.json" with { type: "json" };
import policy from "../write-rules/examples/gemara/min-ctl-006-policy.json" with { type: "json" };
import { convertGemara } from "./convert-gemara.ts";
import { defaultThresholds } from "./rule-set.ts";

const requirementId = "apa-ctl-006-execute-prohibit.ar01";

test("each assessment requirement becomes one Jev rule with the default thresholds", () => {
  const result = convertGemara([catalog, policy]);

  expect(result).toEqual({
    ok: true,
    rules: [
      {
        id: requirementId,
        controlId: "apa-ctl-006-execute-prohibit",
        question: expect.any(String),
        thresholds: defaultThresholds,
      },
    ],
    manual: [],
  });
});

test("the question carries the requirement text and the policy values, so Clef sees the limits", () => {
  const result = convertGemara([catalog, policy]);
  if (!result.ok) throw new Error(result.error);
  const question = result.rules[0]?.question ?? "";

  expect(question).toContain("MUST NOT be initiated by the AI Portfolio Assistant");
  expect(question).toContain("Blocked order intents (blocked-intents): demo.SubmitOrders");
});

test("a control catalog alone converts, with no policy values in the question", () => {
  const result = convertGemara([catalog]);
  if (!result.ok) throw new Error(result.error);

  expect(result.rules.map((rule) => rule.id)).toEqual([requirementId]);
  expect(result.rules[0]?.question).not.toContain("blocked-intents");
});

test("a requirement the policy marks Manual is kept aside, never sent to Clef", () => {
  const twoRequirements = structuredClone(catalog);
  const text = "Order proposals SHOULD be explained to the portfolio manager.";
  twoRequirements.controls[0]!["assessment-requirements"].push({
    ...twoRequirements.controls[0]!["assessment-requirements"][0]!,
    id: "apa-ctl-006-execute-prohibit.ar02",
    text,
  });
  const withManualPlan = structuredClone(policy);
  const plan = withManualPlan.adherence["assessment-plans"][0]!;
  withManualPlan.adherence["assessment-plans"].push({
    ...plan,
    id: "ap-manual",
    "requirement-id": "apa-ctl-006-execute-prohibit.ar02",
    "evaluation-methods": [{ ...plan["evaluation-methods"][0]!, mode: "Manual" }],
  });

  const result = convertGemara([twoRequirements, withManualPlan]);
  if (!result.ok) throw new Error(result.error);

  expect(result.rules.map((rule) => rule.id)).toEqual([requirementId]);
  expect(result.manual).toEqual([
    { id: "apa-ctl-006-execute-prohibit.ar02", controlId: "apa-ctl-006-execute-prohibit", text },
  ]);
});

test("Gemara where every requirement is Manual is refused, as nothing would run", () => {
  const manualPolicy = structuredClone(policy);
  manualPolicy.adherence["assessment-plans"][0]!["evaluation-methods"][0]!.mode = "Manual";

  const result = convertGemara([catalog, manualPolicy]);

  expect(result).toEqual({
    ok: false,
    error: "No requirement can be checked automatically: every one is marked Manual",
  });
});

test("Gemara with no control catalog is refused, as only controls hold rules", () => {
  expect(convertGemara([policy])).toEqual({
    ok: false,
    error: "Send at least one ControlCatalog: its assessment requirements become the rules",
  });
});

test("the same requirement id in two catalogs is refused, as rule ids must be unique", () => {
  expect(convertGemara([catalog, catalog])).toEqual({
    ok: false,
    error: `Requirement id ${requirementId} appears more than once`,
  });
});
