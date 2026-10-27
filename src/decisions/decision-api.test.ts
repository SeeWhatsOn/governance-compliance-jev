import { afterEach, expect, test } from "bun:test";
import catalog from "../write-rules/examples/gemara/min-ctl-006-control-catalog.json" with { type: "json" };
import policy from "../write-rules/examples/gemara/min-ctl-006-policy.json" with { type: "json" };
import { startTestEngine, type TestEngine } from "../engine/start-test-engine.ts";
import { createFakeClef, type FakeClefOptions } from "./clef/fake-clef.ts";
import type { Decision } from "./decide.ts";

const ruleId = "apa-ctl-006-execute-prohibit.ar01";

const submitOrders = {
  kind: "raiseIntent",
  sourceAppId: "ai-portfolio-assistant",
  intent: "demo.SubmitOrders",
  context: { type: "fdc3.order", side: "buy", quantity: 1000 },
  correlationId: "corr-1",
};

let engine: TestEngine | undefined;

afterEach(async () => {
  await engine?.stop();
  engine = undefined;
});

// Starts an engine with the given Clef answers and one uploaded rule set; returns the set's UUID.
async function engineWithRuleSet(clef: FakeClefOptions) {
  const fake = createFakeClef(clef);
  engine = await startTestEngine({ deps: { clef: fake.clef } });
  const res = await engine.request("/engines/test-engine/rule-sets", {
    method: "POST",
    body: JSON.stringify({ documents: [catalog, policy] }),
  });
  const { ruleSetId } = (await res.json()) as { ruleSetId: string };
  return { ruleSetId, calls: fake.calls };
}

function decide(ruleSetId: string, body: unknown): Promise<Response> {
  return engine!.request(`/engines/test-engine/rule-sets/${ruleSetId}/decide`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

test("the middleware sends an action with a rule set UUID and gets Block, the rule and its score", async () => {
  const { ruleSetId } = await engineWithRuleSet({ scores: { [ruleId]: 0.94 } });

  const res = await decide(ruleSetId, submitOrders);

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    decisionId: expect.stringMatching(/^dec-/),
    engineId: "test-engine",
    ruleSetId,
    outcome: "Block",
    message: `Blocked by ${ruleId} (score 0.94).`,
    correlationId: "corr-1",
    decidedAt: expect.any(String),
    clef: { model: "clef-fake", status: "answered" },
    rules: [{ ruleId, controlId: "apa-ctl-006-execute-prohibit", score: 0.94, outcome: "Block" }],
  });
});

test("Clef gets the rule set's questions and the action, never the correlation id", async () => {
  const { ruleSetId, calls } = await engineWithRuleSet({ scores: { [ruleId]: 0.1 } });

  await decide(ruleSetId, submitOrders);

  expect(calls).toHaveLength(1);
  const { correlationId: _, ...state } = submitOrders;
  expect(calls[0]).toEqual({ state, questions: [{ id: ruleId, text: expect.any(String) }] });
});

test("Clef down means Review, with the reason in the decision", async () => {
  const { ruleSetId } = await engineWithRuleSet({ mode: "fail" });

  const decision = (await (await decide(ruleSetId, submitOrders)).json()) as Decision;

  expect(decision.outcome).toBe("Review");
  expect(decision.clef).toEqual({
    model: "clef-fake",
    status: "unavailable",
    detail: "fake Clef is down",
  });
});

test("every decision is logged and can be fetched by its id", async () => {
  const { ruleSetId } = await engineWithRuleSet({ scores: { [ruleId]: 0.1 } });
  const decision = (await (await decide(ruleSetId, submitOrders)).json()) as Decision;

  const res = await engine!.request(`/engines/test-engine/decisions/${decision.decisionId}`);

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual(decision);
});

test("an unknown rule set or decision id is 404", async () => {
  await engineWithRuleSet({});

  const unknownSet = await decide(crypto.randomUUID(), submitOrders);
  const unknownDecision = await engine!.request("/engines/test-engine/decisions/dec-nope");

  expect([unknownSet.status, unknownDecision.status]).toEqual([404, 404]);
});

test("a body that is not an FDC3 activity is 400 with what is wrong", async () => {
  const { ruleSetId } = await engineWithRuleSet({});

  const res = await decide(ruleSetId, { kind: "raiseIntent", sourceAppId: "x" });

  expect(res.status).toBe(400);
  expect(((await res.json()) as { error: string }).error).toContain("intent");
});
