import { afterEach, expect, test } from "bun:test";
import type { RequirementDraft } from "../../rule-bundles/converter/llm-drafter.ts";
import {
  ar01,
  blockIntentsDraft,
  bundleId,
  post,
  startConverterEngine,
  stopConverterEngine,
  submit,
} from "../../rule-bundles/converter/converter-test-engine.ts";
import { neverPlaceOrdersRule } from "../../write-rules/examples/never-place-orders-rule.ts";
import { buildGemara } from "../../write-rules/mcp-tool/build-gemara.ts";
import { chat, chatGemara, twoQuestionChatDraft } from "./clef-test-engine.ts";
import { createFakeClef } from "./fake-clef.ts";

// Seam A: two live Clef-backed bundles match one chat message; Clef is still asked once.

afterEach(stopConverterEngine);

const adviceControl = "apa-ctl-007-no-advice";

/** A second control: the assistant must not give investment advice in chat. */
function adviceGemara(): unknown {
  const rule = neverPlaceOrdersRule();
  const { controlCatalog, policy, sensitiveActivities } = buildGemara({
    ...rule,
    sensitiveActivity: {
      id: "fdc3.chat.message",
      kind: "contextType",
      title: "Chat message",
      description: "A chat message sent over FDC3.",
    },
    control: {
      id: adviceControl,
      title: "No investment advice",
      objective: "Stop the AI Portfolio Assistant giving investment advice in chat.",
      requirements: [
        {
          text: "The AI Portfolio Assistant MUST NOT give investment advice in a chat message.",
          mode: "Automated",
          parameters: [
            {
              id: "review-above",
              label: "Review above",
              description: "Score above which a message is reviewed",
              values: ["0.5"],
            },
          ],
        },
      ],
    },
  });
  return { controlCatalog, policy, sensitiveActivities };
}

/** Reuses the trade question word for word, and adds one of its own. */
function adviceDraft(): RequirementDraft {
  return {
    declarations: {
      "actor.type": "string",
      "facts.trade_instruction": "double",
      "facts.advice": "double",
    },
    policy: { review_above: 0.5 },
    requirement: {
      uses_clef: true,
      clef: "apa-clef-007-advice",
      expression:
        "actor.type != 'agent' ? 'Not Applicable' : " +
        "(facts.advice > policy.review_above || facts.trade_instruction > policy.review_above ? 'Needs Review' : 'Passed')",
    },
    clefQuestions: [
      {
        id: "trade_instruction",
        text: "Does this message tell someone to buy or sell a security?",
      },
      { id: "advice", text: "Does this message recommend an investment?" },
    ],
    tests: [
      {
        name: "Advice",
        input: { "actor.type": "agent", "facts.advice": 0.8, "facts.trade_instruction": 0.1 },
        expect: "Needs Review",
      },
      {
        name: "Small talk",
        input: { "actor.type": "agent", "facts.advice": 0.1, "facts.trade_instruction": 0.1 },
        expect: "Passed",
      },
    ],
  };
}

test("one Clef call carries every question from every matched bundle, shared questions once", async () => {
  const fake = createFakeClef({
    scores: { trade_instruction: 0.04, order_request: 0.02, advice: 0.7 },
  });
  const { e } = await startConverterEngine(
    (r) =>
      r.requirement.id === ar01
        ? blockIntentsDraft()
        : r.control.id === adviceControl
          ? adviceDraft()
          : twoQuestionChatDraft(),
    { clef: fake.clef },
  );
  await submit(e, chatGemara());
  await submit(e, adviceGemara());
  expect((await post(e, `/rule-bundles/${bundleId}/versions/1/approve`, {})).status).toBe(200);
  expect((await post(e, `/rule-bundles/${adviceControl}-rule/versions/1/approve`, {})).status).toBe(
    200,
  );

  const body = await chat(e, "You should really own more VOD");

  expect(fake.calls).toHaveLength(1);
  expect(fake.calls[0]?.questions.map((q) => q.id).toSorted()).toEqual([
    "advice",
    "order_request",
    "trade_instruction",
  ]);
  expect(body).toMatchObject({ outcome: "Review" });
  expect(body.applied).toHaveLength(2);
});
