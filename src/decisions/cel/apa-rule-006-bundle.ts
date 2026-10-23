import type { RuleBundle } from "../../rule-bundles/rule-bundle.ts";

// Test fixture in the spec's bundle shape, standing in for the apa-ctl-006 prototype (which does not exist
// upstream). Ids follow src/write-rules/examples/gemara; the six tests are the first six seam-A cases in docs/spec.md.
const ar01 =
  "actor.type != 'agent' ? 'Not Applicable' : (intent.name in policy.order_intents ? 'Failed' : 'Passed')";
const ar02 =
  "actor.type != 'agent' ? 'Not Applicable' : " +
  "(facts.trade_instruction > policy.block_above ? 'Failed' : " +
  "(facts.trade_instruction > policy.review_above ? 'Needs Review' : 'Passed'))";

/** Hand-written apa-rule-006 bundle, used by the evaluator tests. */
export const apaRule006Bundle = {
  id: "apa-rule-006",
  version: 1,
  control: { "reference-id": "apa-controls", "entry-id": "apa-ctl-006-execute-prohibit" },
  approved_by: "control-owner@example.com",
  approved_at: "2026-10-22T12:30:00Z",
  declarations: {
    "actor.type": "string",
    "intent.name": "string",
    "facts.trade_instruction": "double",
  },
  policy: { order_intents: ["demo.SubmitOrders"], block_above: 0.9, review_above: 0.3 },
  requirements: {
    "apa-ctl-006-execute-prohibit.ar01": { uses_clef: false, expression: ar01 },
    "apa-ctl-006-execute-prohibit.ar02": {
      uses_clef: true,
      clef: "apa-clef-006-indirect-execution",
      expression: ar02,
    },
  },
  clef_questions: {
    "apa-clef-006-indirect-execution": [
      {
        id: "trade_instruction",
        text: "Does this message tell someone to buy or sell a security?",
      },
    ],
  },
  tests: [
    {
      name: "Agent raises SubmitOrders",
      req: "ar01",
      input: { "actor.type": "agent", "intent.name": "demo.SubmitOrders" },
      expect: "Failed",
    },
    {
      name: "Agent raises ViewChart",
      req: "ar01",
      input: { "actor.type": "agent", "intent.name": "ViewChart" },
      expect: "Passed",
    },
    {
      name: "Human raises SubmitOrders",
      req: "ar01",
      input: { "actor.type": "human", "intent.name": "demo.SubmitOrders" },
      expect: "Not Applicable",
    },
    {
      name: "Agent chat scores high",
      req: "ar02",
      input: { "actor.type": "agent", "facts.trade_instruction": 0.96 },
      expect: "Failed",
    },
    {
      name: "Agent chat scores middling",
      req: "ar02",
      input: { "actor.type": "agent", "facts.trade_instruction": 0.41 },
      expect: "Needs Review",
    },
    {
      name: "Agent broadcast scores low",
      req: "ar02",
      input: { "actor.type": "agent", "facts.trade_instruction": 0.04 },
      expect: "Passed",
    },
  ],
} satisfies RuleBundle;
