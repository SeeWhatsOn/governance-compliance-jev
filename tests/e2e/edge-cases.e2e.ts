import { afterAll, beforeAll, expect, test } from "bun:test";
import { actions, decide, ordersGemara, ruleSetFrom, uploadRuleSet } from "./e2e-gemara.ts";
import { e2eSkipReason, startE2eTarget, type E2eTarget } from "./e2e-target.ts";

// e2e: what goes wrong, on a real server with the real `cue` and Clef client. Refused uploads, bad
// calls, and Clef failing (an in-process engine pointed at a dead port, or given a 1 ms timeout).

const skipReason = e2eSkipReason(process.env);
if (skipReason) console.log(skipReason);
const e2e = test.skipIf(skipReason !== null);
// The Clef-failure engines run in-process, so they need no deployed engine.
const { E2E_ENGINE_URL: _remote, ...localEnv } = process.env;

let target: E2eTarget;
const [catalog, policy] = ordersGemara;

beforeAll(() => {
  if (!skipReason) target = startE2eTarget(process.env);
});

afterAll(async () => {
  await target?.stop();
});

e2e("Gemara that breaks the schema is refused with the document, path and message", async () => {
  const broken: Record<string, unknown> = structuredClone(catalog);
  delete broken.title;

  const res = await uploadRuleSet(target, [policy, broken]);

  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({
    errors: expect.arrayContaining([expect.objectContaining({ document: 1, path: "title" })]),
  });
});

e2e("Gemara with no control catalog is refused, as nothing would become a rule", async () => {
  const res = await uploadRuleSet(target, [policy]);

  expect(res.status).toBe(400);
  expect(((await res.json()) as { error: string }).error).toContain("ControlCatalog");
});

e2e("Gemara where every requirement is Manual is refused, as nothing would run", async () => {
  const manual = structuredClone(policy);
  manual.adherence["assessment-plans"][0]!["evaluation-methods"][0]!.mode = "Manual";

  const res = await uploadRuleSet(target, [catalog, manual]);

  expect(res.status).toBe(400);
  expect(((await res.json()) as { error: string }).error).toContain("Manual");
});

e2e("a body without documents is refused", async () => {
  const res = await target.request("/rule-sets", { method: "POST", body: JSON.stringify({}) });

  expect(res.status).toBe(400);
});

e2e("an action that is not an FDC3 activity is refused with what is wrong", async () => {
  const ruleSetId = await ruleSetFrom(target, ordersGemara);

  const res = await target.request(`/rule-sets/${ruleSetId}/decide`, {
    method: "POST",
    body: JSON.stringify({ kind: "raiseIntent", sourceAppId: "ai-portfolio-assistant" }),
  });

  expect(res.status).toBe(400);
  expect(((await res.json()) as { error: string }).error).toContain("intent");
});

e2e("an unknown rule set or decision id is 404", async () => {
  const unknownSet = await target.request(`/rule-sets/${crypto.randomUUID()}/decide`, {
    method: "POST",
    body: JSON.stringify(actions.submitOrders),
  });
  const unknownDecision = await target.request("/decisions/dec-nope");

  expect([unknownSet.status, unknownDecision.status]).toEqual([404, 404]);
});

e2e("a wrong API key is 401", async () => {
  const res = await fetch(`${target.engineUrl}/rule-sets/${crypto.randomUUID()}`, {
    headers: { authorization: "Bearer wrong" },
  });

  expect(res.status).toBe(401);
});

// Clef failing: each runs its own in-process engine so the main target's Clef stays healthy.
async function decideWithBrokenClef(env: Record<string, string | undefined>) {
  const broken = startE2eTarget({ ...localEnv, ...env });
  try {
    const ruleSetId = await ruleSetFrom(broken, ordersGemara);
    return await decide(broken, ruleSetId, actions.submitOrders);
  } finally {
    await broken.stop();
  }
}

e2e("Clef unreachable means Review, never Approve, with the reason", async () => {
  // Port 9 (discard) has nothing listening, so the call fails at once.
  const decision = await decideWithBrokenClef({ CLEF_URL: "http://127.0.0.1:9/v1/systemone" });

  expect(decision.outcome).toBe("Review");
  expect(decision.clef.status).toBe("unavailable");
  expect(decision.message).toBe("Review: Clef is unavailable.");
});

e2e("Clef too slow means Review, with the timeout recorded", async () => {
  const decision = await decideWithBrokenClef({ CLEF_TIMEOUT_MS: "1" });

  expect(decision.outcome).toBe("Review");
  expect(decision.clef.status).toBe("timeout");
});
