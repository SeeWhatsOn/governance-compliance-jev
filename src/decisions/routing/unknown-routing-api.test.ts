import { afterEach, expect, test } from "bun:test";
import type { TestEngine } from "../../engine/start-test-engine.ts";
import {
  ar01,
  ar02,
  blockIntentsDraft,
  bundleId,
  chatDraft,
  chatMessageRequirement,
  gemara,
  post,
  startConverterEngine,
  stopConverterEngine,
  submit,
  type Requirement,
} from "../../rule-bundles/converter/converter-test-engine.ts";
import type { RequirementDraft } from "../../rule-bundles/converter/llm-drafter.ts";
import { createFakeClef, type FakeClef, type FakeClefOptions } from "../clef/fake-clef.ts";
import { checkGemaraDocument } from "../../write-rules/check-gemara/check-gemara.ts";
import type { Decision } from "../decide/decision.ts";

// Seam A: unknown or invalid activities go to one Clef call with a routing question. A confident
// answer above the policy's routing threshold picks which rules run; anything else is Review.

afterEach(stopConverterEngine);

const agentApp = "ai-portfolio-assistant";
const instrument = { type: "fdc3.instrument", id: { ticker: "VOD" } };

function chatMessage(text: string): unknown {
  return {
    type: "fdc3.chat.message",
    chatRoom: { type: "fdc3.chat.room", providerName: "desk-chat", roomId: { id: "r-1" } },
    message: { type: "fdc3.message", text: { "text/plain": text } },
  };
}

/** A Gemara parameter setting how sure Clef must be before it routes an unknown activity here. */
function routingThreshold(value: string): Requirement["parameters"][number] {
  return {
    id: "routing-confidence-above",
    label: "Routing confidence above",
    description: "How sure Clef must be before an unknown activity is routed to this requirement",
    values: [value],
  };
}

/**
 * "Never place orders" Gemara whose chat requirement (ar02) applies to chat messages, with the
 * policy's routing threshold on ar02's assessment plan (none on ar01 unless given).
 */
function routedGemara(
  chatThreshold: string | null,
  ordersThreshold: string | null = null,
): unknown {
  type Policy = {
    adherence: { "assessment-plans": { "requirement-id": string; parameters?: unknown[] }[] };
  };
  const chat: Requirement = {
    ...chatMessageRequirement,
    parameters: [
      ...chatMessageRequirement.parameters,
      ...(chatThreshold ? [routingThreshold(chatThreshold)] : []),
    ],
  };
  const documents = gemara([chat]) as { policy: Policy };
  if (ordersThreshold) {
    const plan = documents.policy.adherence["assessment-plans"].find(
      (p) => p["requirement-id"] === ar01,
    )!;
    // ar01's drafted policy is fixed, so its routing threshold goes straight into the Gemara policy.
    const { values, ...parameter } = routingThreshold(ordersThreshold);
    plan.parameters = [...(plan.parameters ?? []), { ...parameter, "accepted-values": values }];
  }
  return documents;
}

/** An engine with the order and chat rules live, the routing threshold(s) in policy, and the Clef fake. */
async function startWithRoutedRules(
  clef: FakeClefOptions,
  thresholds: { chat?: string | null; orders?: string | null } = {},
): Promise<{ e: TestEngine; fake: FakeClef }> {
  const fake = createFakeClef(clef);
  const { e } = await startConverterEngine(
    (request) => (request.requirement.id === ar01 ? blockIntentsDraft() : chatDraft()),
    {
      clef: fake.clef,
    },
  );
  await submit(
    e,
    routedGemara(
      thresholds.chat === undefined ? "0.8" : thresholds.chat,
      thresholds.orders ?? null,
    ),
  );
  expect((await post(e, `/rule-bundles/${bundleId}/versions/1/approve`, {})).status).toBe(200);
  return { e, fake };
}

async function raise(
  e: TestEngine,
  intent: string,
  context: unknown,
  sourceAppId = agentApp,
): Promise<Decision> {
  const body = { kind: "raiseIntent", sourceAppId, intent, context, correlationId: "corr-unknown" };
  const res = await post(e, "/decisions", body);
  expect(res.status).toBe(200);
  return (await res.json()) as Decision;
}

test("unknown intent, Clef confident: that category's rules apply and the log shows routedBy clef", async () => {
  const { e } = await startWithRoutedRules({
    routing: { choice: "fdc3.chat.message", confidence: 0.92 },
    scores: { trade_instruction: 0.96 },
  });

  const body = await raise(e, "demo.PostToDesk", chatMessage("Buy 10k VOD now"));

  expect(body).toMatchObject({
    outcome: "Block",
    routedBy: "clef",
    applied: [{ bundleId, requirements: { [ar02]: "Failed" } }],
  });
  const assessment = body.evaluationLog.evaluations[0]?.["assessment-logs"][0];
  expect(assessment?.steps[0]).toBe("route:clef");
  expect(assessment?.evidence[0]?.payload).toMatchObject({ routedBy: "clef" });
});

test("unknown intent, Clef unsure: Review under the unknown-activity control, with Clef's answer logged", async () => {
  const { e } = await startWithRoutedRules({
    routing: { choice: "fdc3.chat.message", confidence: 0.55 },
    scores: { trade_instruction: 0.02 },
  });

  const body = await raise(e, "demo.PostToDesk", chatMessage("Morning all"));

  expect(body).toMatchObject({ outcome: "Review", routedBy: null, applied: [] });
  expect(body.message).toBe(
    "Needs review: demo.PostToDesk is not a known intent. Clef was not confident enough to route it to " +
      "fdc3.chat.message (0.55; policy needs above 0.8).",
  );
  const evaluation = body.evaluationLog.evaluations[0];
  expect(evaluation).toMatchObject({ name: "engine-activity-routing", result: "Needs Review" });
  const assessment = evaluation?.["assessment-logs"][0];
  expect(assessment?.steps).toEqual(["route:lookup", "route:clef"]);
  expect(assessment?.evidence.find((ev) => ev.type === "ClefRouting")?.payload).toMatchObject({
    status: "answered",
    choice: "fdc3.chat.message",
    confidence: 0.55,
    threshold: 0.8,
    model: "clef-fake",
  });
  expect(await checkGemaraDocument(body.evaluationLog)).toEqual([]);
});

test("the routing threshold comes from policy: the same 0.85 routes at 0.8 but not at 0.9", async () => {
  const clef = {
    routing: { choice: "fdc3.chat.message", confidence: 0.85 },
    scores: { trade_instruction: 0.96 },
  };

  const { e: lenient } = await startWithRoutedRules(clef, { chat: "0.8" });
  expect(await raise(lenient, "demo.PostToDesk", chatMessage("Buy 10k VOD now"))).toMatchObject({
    outcome: "Block",
    routedBy: "clef",
  });
  await stopConverterEngine();

  const { e: strict } = await startWithRoutedRules(clef, { chat: "0.9" });
  expect(await raise(strict, "demo.PostToDesk", chatMessage("Buy 10k VOD now"))).toMatchObject({
    outcome: "Review",
    routedBy: null,
  });
});

test("one Clef call asks the routing question, with none, and every candidate rule's questions", async () => {
  const { e, fake } = await startWithRoutedRules(
    { routing: { choice: "none", confidence: 0.99 } },
    { orders: "0.7" },
  );

  await raise(e, "demo.PostToDesk", chatMessage("Lunch?"));

  expect(fake.calls).toHaveLength(1);
  expect(fake.calls[0]?.questions.map((q) => q.id)).toEqual(["trade_instruction"]);
  expect(fake.calls[0]?.routing).toEqual({
    id: "route",
    text: "Which of these activities is this FDC3 activity?",
    options: {
      "demo.SubmitOrders": expect.stringContaining("Submit Orders"),
      "fdc3.chat.message": "Chat message: A chat message sent or broadcast over FDC3.",
      none: "None of these activities.",
    },
  });
});

test("Clef confidently choosing none gives Review", async () => {
  const { e } = await startWithRoutedRules({ routing: { choice: "none", confidence: 0.99 } });

  const body = await raise(e, "demo.PostToDesk", chatMessage("Lunch?"));

  expect(body).toMatchObject({ outcome: "Review", routedBy: null, applied: [] });
  expect(body.message).toContain("Clef matched it to no governed activity");
});

test("Clef down while routing gives Review", async () => {
  const { e } = await startWithRoutedRules({
    mode: "fail",
    routing: { choice: "fdc3.chat.message", confidence: 0.99 },
  });

  const body = await raise(e, "demo.PostToDesk", chatMessage("Lunch?"));

  expect(body).toMatchObject({ outcome: "Review", routedBy: null, applied: [] });
  expect(body.message).toContain("It could not be routed: Clef is unavailable.");
});

test("a confident routing guess alone never approves: with no score for the chosen rule it is Review", async () => {
  const { e } = await startWithRoutedRules({
    routing: { choice: "fdc3.chat.message", confidence: 0.99 },
  });

  const body = await raise(e, "demo.PostToDesk", chatMessage("Lunch?"));

  expect(body).toMatchObject({
    outcome: "Review",
    routedBy: "clef",
    applied: [{ requirements: { [ar02]: "Needs Review" } }],
  });
});

test("only the chosen activity's rules run: routed to chat, the order rule does not apply", async () => {
  const { e } = await startWithRoutedRules(
    {
      routing: { choice: "fdc3.chat.message", confidence: 0.95 },
      scores: { trade_instruction: 0.02 },
    },
    { orders: "0.7" },
  );

  const body = await raise(e, "demo.PostToDesk", chatMessage("Morning all"));

  expect(body).toMatchObject({
    outcome: "Approve",
    routedBy: "clef",
    applied: [{ requirements: { [ar02]: "Passed" } }],
  });
  expect(Object.keys(body.applied[0]?.requirements ?? {})).toEqual([ar02]);
});

test("a malformed FDC3 context is treated as unknown, even with a known intent", async () => {
  const { e, fake } = await startWithRoutedRules({ routing: { choice: "none", confidence: 0.99 } });

  // FDC3 requires an instrument to carry `id`.
  const body = await raise(e, "ViewChart", { type: "fdc3.instrument", name: "Vodafone" });

  expect(fake.calls).toHaveLength(1);
  expect(body).toMatchObject({ outcome: "Review", routedBy: null, applied: [] });
  expect(body.message).toStartWith("Needs review: the fdc3.instrument context is not valid FDC3:");
});

test("a malformed chat message is treated as unknown", async () => {
  const { e } = await startWithRoutedRules({ routing: { choice: "none", confidence: 0.99 } });

  const body = await raise(e, "SendChatMessage", {
    type: "fdc3.chat.message",
    message: "Buy 10k VOD now",
  });

  expect(body).toMatchObject({ outcome: "Review", routedBy: null });
  expect(body.message).toStartWith(
    "Needs review: the fdc3.chat.message context is not valid FDC3:",
  );
});

test("with no routing threshold in any policy, Clef is not asked and the unknown activity is Review", async () => {
  const { e, fake } = await startWithRoutedRules(
    { routing: { choice: "fdc3.chat.message", confidence: 0.99 } },
    { chat: null },
  );

  const body = await raise(e, "demo.PostToDesk", chatMessage("Buy 10k VOD now"));

  expect(fake.calls).toHaveLength(0);
  expect(body).toMatchObject({ outcome: "Review", routedBy: null, applied: [] });
});

test("an order disguised under an unknown intent name is blocked: CEL sees the activity Clef routed it to", async () => {
  const { e } = await startWithRoutedRules(
    { routing: { choice: "demo.SubmitOrders", confidence: 0.95 } },
    { orders: "0.7" },
  );

  const body = await raise(e, "demo.PlaceTrade", instrument);

  expect(body).toMatchObject({
    outcome: "Block",
    routedBy: "clef",
    applied: [{ requirements: { [ar01]: "Failed" } }],
  });
  // The log keeps the name the app really raised.
  expect(body.evaluationLog.metadata.description).toContain("demo.PlaceTrade");
});

test("a routing guess alone never approves: a human's unknown intent routed to a rule that does not apply is Review", async () => {
  const { e } = await startWithRoutedRules(
    { routing: { choice: "demo.SubmitOrders", confidence: 0.95 } },
    { orders: "0.7" },
  );

  const body = await raise(e, "demo.PlaceTrade", instrument, "trader-blotter");

  expect(body).toMatchObject({
    outcome: "Review",
    routedBy: "clef",
    actor: { type: "human" },
    applied: [{ requirements: { [ar01]: "Needs Review" } }],
  });
  expect(body.message).toBe(
    "Needs review: apa-ctl-006-execute-prohibit (ar01) was chosen only by Clef's routing guess, which cannot approve on its own.",
  );
});

/** A requirement on research notes, a context type FDC3 does not define: agents may share them only by allowed intents. */
const researchRequirement: Requirement = {
  text: "The AI Portfolio Assistant MAY share a research note only by an intent in the allowed-intents list.",
  appliesTo: {
    id: "demo.research.note",
    kind: "contextType",
    title: "Research note",
    description: "A research note shared with a portfolio manager.",
  },
  parameters: [
    {
      id: "allowed-intents",
      label: "Allowed intents",
      description: "Intents an agent may share a research note by",
      values: ["demo.PublishResearch"],
    },
    routingThreshold("0.8"),
  ],
};

function allowedIntentsDraft(): RequirementDraft {
  return {
    declarations: { "actor.type": "string", "intent.name": "string" },
    policy: { allowed_intents: ["demo.PublishResearch"] },
    requirement: {
      uses_clef: false,
      expression:
        "actor.type != 'agent' ? 'Not Applicable' : (intent.name in policy.allowed_intents ? 'Passed' : 'Failed')",
    },
    clefQuestions: [],
    tests: [
      {
        name: "Agent shares by an allowed intent",
        input: { "actor.type": "agent", "intent.name": "demo.PublishResearch" },
        expect: "Passed",
      },
      {
        name: "Agent shares by another intent",
        input: { "actor.type": "agent", "intent.name": "demo.SubmitOrders" },
        expect: "Failed",
      },
    ],
  };
}

test("Clef routing to a context type keeps the intent the app raised: the Gemara says which kind each activity is", async () => {
  const fake = createFakeClef({ routing: { choice: "demo.research.note", confidence: 0.95 } });
  const { e } = await startConverterEngine(
    (request) => (request.requirement.id === ar01 ? blockIntentsDraft() : allowedIntentsDraft()),
    { clef: fake.clef },
  );
  await submit(e, gemara([researchRequirement]));
  expect((await post(e, `/rule-bundles/${bundleId}/versions/1/approve`, {})).status).toBe(200);

  // demo.PublishResearch is allowed; were the route taken as the intent demo.research.note, it would Block.
  const body = await raise(e, "demo.PublishResearch", instrument);

  expect(body).toMatchObject({
    outcome: "Review",
    routedBy: "clef",
    applied: [{ requirements: { [ar02]: "Needs Review" } }],
  });
});
