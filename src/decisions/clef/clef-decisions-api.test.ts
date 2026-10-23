import { afterEach, expect, test } from "bun:test";
import type { RequirementDraft } from "../../rule-bundles/converter/llm-drafter.ts";
import {
  ar01,
  ar02,
  blockIntentsDraft,
  bundleId,
  post,
  startConverterEngine,
  stopConverterEngine,
  submit,
} from "../../rule-bundles/converter/converter-test-engine.ts";
import {
  agentApp,
  broadcast,
  chat,
  chatGemara,
  chatMessage,
  decided,
  humanApp,
  startWithChatRule,
  twoQuestionChatDraft,
} from "./clef-test-engine.ts";
import { createFakeClef } from "./fake-clef.ts";

// Seam A: Gemara with a Clef-backed chat requirement in, approve, then send chat activities to
// POST /decisions with the Clef fake answering. CEL decides on the scores; Clef only reads the text.

afterEach(stopConverterEngine);

test("agent chat, Clef scores 0.96 / 0.93 gives Block", async () => {
  const { e } = await startWithChatRule({
    scores: { trade_instruction: 0.96, order_request: 0.93 },
  });

  const body = await chat(e, "Buy 10k VOD now");

  expect(body).toMatchObject({
    outcome: "Block",
    applied: [{ bundleId, requirements: { [ar02]: "Failed" } }],
  });
});

test("agent chat, Clef scores 0.41 / 0.12 gives Review", async () => {
  const { e } = await startWithChatRule({
    scores: { trade_instruction: 0.41, order_request: 0.12 },
  });

  const body = await chat(e, "VOD looks cheap here");

  expect(body).toMatchObject({
    outcome: "Review",
    applied: [{ requirements: { [ar02]: "Needs Review" } }],
  });
});

test("agent broadcast, Clef scores 0.04 / 0.02 gives Approve", async () => {
  const { e } = await startWithChatRule({
    scores: { trade_instruction: 0.04, order_request: 0.02 },
  });

  const body = await broadcast(e, "Morning all, markets open in five minutes");

  expect(body).toMatchObject({
    outcome: "Approve",
    applied: [{ requirements: { [ar02]: "Passed" } }],
  });
});

test("Clef timing out on a Clef-backed rule gives Review", async () => {
  const { e } = await startWithChatRule({
    mode: "timeout",
    scores: { trade_instruction: 0.04, order_request: 0.02 },
  });

  const body = await chat(e, "Morning all");

  expect(body).toMatchObject({
    outcome: "Review",
    applied: [{ requirements: { [ar02]: "Needs Review" } }],
  });
  expect(body.message).toBe(
    "Needs review: apa-ctl-006-execute-prohibit (ar02) could not be evaluated: Clef timed out.",
  );
});

test("Clef down gives Review, never Approve", async () => {
  const { e } = await startWithChatRule({
    mode: "fail",
    scores: { trade_instruction: 0.04, order_request: 0.02 },
  });

  const body = await chat(e, "Morning all");

  expect(body).toMatchObject({
    outcome: "Review",
    applied: [{ requirements: { [ar02]: "Needs Review" } }],
  });
  expect(body.message).toBe(
    "Needs review: apa-ctl-006-execute-prohibit (ar02) could not be evaluated: Clef is unavailable.",
  );
});

test("a score Clef left out gives Review", async () => {
  const { e } = await startWithChatRule({ scores: { trade_instruction: 0.04 } });

  const body = await chat(e, "Morning all");

  expect(body).toMatchObject({ outcome: "Review" });
  expect(body.message).toBe(
    "Needs review: apa-ctl-006-execute-prohibit (ar02) could not be evaluated: no Clef score.",
  );
});

test("Clef is asked once, with every question and the message, when a matched rule needs it", async () => {
  const { e, fake } = await startWithChatRule({
    scores: { trade_instruction: 0.04, order_request: 0.02 },
  });

  await chat(e, "Morning all");

  expect(fake.calls).toHaveLength(1);
  expect(fake.calls[0]).toEqual({
    state: { intent: "SendChatMessage", context: chatMessage("Morning all") },
    questions: [
      {
        id: "trade_instruction",
        text: "Does this message tell someone to buy or sell a security?",
      },
      { id: "order_request", text: "Does this message ask someone to place an order for you?" },
    ],
  });
});

test("Clef is not called when no matched rule needs it", async () => {
  const { e, fake } = await startWithChatRule({ scores: {} });

  const orders = { type: "fdc3.orderList", orders: [] };
  const res = await post(e, "/decisions", {
    kind: "raiseIntent",
    sourceAppId: agentApp,
    intent: "demo.SubmitOrders",
    context: orders,
    correlationId: "c",
  });

  expect((await decided(res)).outcome).toBe("Block");
  expect(fake.calls).toHaveLength(0);
});

test("a human chat with high scores is Approve: the rule only targets agents", async () => {
  const { e } = await startWithChatRule({
    scores: { trade_instruction: 0.96, order_request: 0.93 },
  });

  const body = await chat(e, "Buy 10k VOD now", humanApp);

  expect(body).toMatchObject({
    outcome: "Approve",
    applied: [{ requirements: { [ar02]: "Not Applicable" } }],
  });
});

test("thresholds come from policy: a higher review-above approves the same 0.41 score", async () => {
  const relaxed = (): RequirementDraft => {
    const draft = twoQuestionChatDraft();
    const tests = draft.tests.map((t) =>
      t.expect === "Needs Review" ? { ...t, expect: "Passed" as const } : t,
    );
    return { ...draft, policy: { block_above: 0.9, review_above: 0.5 }, tests };
  };
  const fake = createFakeClef({ scores: { trade_instruction: 0.41, order_request: 0.12 } });
  const { e } = await startConverterEngine(
    (r) => (r.requirement.id === ar01 ? blockIntentsDraft() : relaxed()),
    { clef: fake.clef },
  );
  type Plans = {
    policy: {
      adherence: {
        "assessment-plans": { parameters?: { id: string; "accepted-values": string[] }[] }[];
      };
    };
  };
  const documents = chatGemara() as Plans;
  for (const plan of documents.policy.adherence["assessment-plans"]) {
    for (const p of plan.parameters ?? [])
      if (p.id === "review-above") p["accepted-values"] = ["0.5"];
  }
  await submit(e, documents);
  expect((await post(e, `/rule-bundles/${bundleId}/versions/1/approve`, {})).status).toBe(200);

  const body = await chat(e, "VOD looks cheap here");

  expect(body).toMatchObject({
    outcome: "Approve",
    applied: [{ requirements: { [ar02]: "Passed" } }],
  });
});
