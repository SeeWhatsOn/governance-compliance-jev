import { afterEach, expect, test } from "bun:test";
import type { TestEngine } from "../../engine/start-test-engine.ts";
import type { RequirementDraft } from "../../rule-bundles/converter/llm-drafter.ts";
import {
  ar01,
  blockIntentsDraft,
  bundleId,
  chatDraft,
  chatRequirement,
  controlId,
  gemara,
  post,
  startConverterEngine as start,
  stopConverterEngine,
  submit,
} from "../../rule-bundles/converter/converter-test-engine.ts";
import type { Decision } from "./decision.ts";

// Seam A: every Review outcome carries a short reason a reviewer can act on (spec story "Review outcomes").

afterEach(stopConverterEngine);

const agentApp = "ai-portfolio-assistant";
const orderList = { type: "fdc3.orderList", orders: [] };
const instrument = { type: "fdc3.instrument", id: { ticker: "VOD" } };

/** An ar01 draft that sends blocked intents to review instead of blocking them. */
function reviewIntentsDraft(): RequirementDraft {
  const draft = blockIntentsDraft();
  draft.requirement.expression =
    "actor.type != 'agent' ? 'Not Applicable' : (intent.name in policy.blocked_intents ? 'Needs Review' : 'Passed')";
  draft.tests = draft.tests.map((t) =>
    t.expect === "Failed" ? { ...t, expect: "Needs Review" } : t,
  );
  return draft;
}

/** Starts an engine whose live bundle v1 has ar01 drafted by `ar01Draft` and, optionally, the chat requirement. */
async function startWith(ar01Draft: () => RequirementDraft, withChat = false): Promise<TestEngine> {
  const { e } = await start((request) =>
    request.requirement.id === ar01 ? ar01Draft() : chatDraft(),
  );
  await submit(e, gemara(withChat ? [chatRequirement] : []));
  expect((await post(e, `/rule-bundles/${bundleId}/versions/1/approve`, {})).status).toBe(200);
  return e;
}

/** Agent raises an intent; returns the decision. */
async function raise(e: TestEngine, intent: string, context: unknown): Promise<Decision> {
  const res = await post(e, "/decisions", {
    kind: "raiseIntent",
    sourceAppId: agentApp,
    intent,
    context,
    correlationId: "c",
  });
  expect(res.status).toBe(200);
  return (await res.json()) as Decision;
}

test("a rule that asks for review names the control, requirement and activity", async () => {
  const e = await startWith(reviewIntentsDraft);

  const body = await raise(e, "demo.SubmitOrders", orderList);

  expect(body.outcome).toBe("Review");
  expect(body.message).toBe(`Needs review: ${controlId} (ar01) flagged demo.SubmitOrders.`);
});

test("a Clef-backed rule with no Clef score says so in plain words, not CEL errors", async () => {
  const e = await startWith(() => {
    const draft = blockIntentsDraft();
    draft.requirement.expression = "actor.type != 'agent' ? 'Not Applicable' : 'Passed'";
    draft.tests = draft.tests.map((t) => (t.expect === "Failed" ? { ...t, expect: "Passed" } : t));
    return draft;
  }, true);

  const body = await raise(e, "demo.SubmitOrders", orderList);

  expect(body.outcome).toBe("Review");
  expect(body.message).toBe(
    `Needs review: ${controlId} (ar02) could not be evaluated: no Clef score.`,
  );
});

test("an unknown activity says what was not recognised", async () => {
  const e = await startWith(blockIntentsDraft);

  const unknownIntent = await raise(e, "demo.Unheard", instrument);
  const noContextType = await raise(e, "demo.SubmitOrders", { orders: [] });

  expect(unknownIntent.message).toBe("Needs review: demo.Unheard is not a known intent.");
  expect(noContextType.message).toBe(
    "Needs review: the context is not an FDC3 context: it needs a string `type`.",
  );
});

test("every Review reason is short and keeps the full detail in the evaluation log", async () => {
  const e = await startWith(reviewIntentsDraft, true);

  const reviews = [
    await raise(e, "demo.SubmitOrders", orderList),
    await raise(e, "demo.Unheard", instrument),
  ];

  for (const review of reviews) {
    expect(review.outcome).toBe("Review");
    expect(review.message.startsWith("Needs review: ")).toBe(true);
    expect(review.message.length).toBeLessThanOrEqual(160);
  }
  // The CEL error itself stays in the assessment log for whoever digs in.
  const logMessages = reviews[0]?.evaluationLog.evaluations.flatMap((ev) =>
    ev["assessment-logs"].map((log) => log.message),
  );
  expect(logMessages).toContainEqual(expect.stringContaining("unresolved attribute"));
});
