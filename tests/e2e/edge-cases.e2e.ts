import { afterAll, beforeAll, expect, test } from "bun:test";
import { actions, decide, ordersGemara, rulesFrom, sendDecide } from "./e2e-gemara.ts";
import { e2eSkipReason, e2eTargetHasKey, startE2eTarget, type E2eTarget } from "./e2e-target.ts";

// e2e: what goes wrong, on a real server with the real Clef client. Bad rules, bad calls, and Clef
// failing (an in-process engine pointed at a dead port, or given a 1 ms timeout).

const skipReason = e2eSkipReason(process.env);
if (skipReason) console.log(skipReason);
const e2e = test.skipIf(skipReason !== null);
// A deployed engine with no API key has no key to get wrong.
const e2eWithKey = test.skipIf(skipReason !== null || !e2eTargetHasKey(process.env));
// The Clef-failure engines run in-process, so they need no deployed engine.
const { E2E_ENGINE_URL: _remote, ...localEnv } = process.env;

let target: E2eTarget;
const rules = rulesFrom(ordersGemara);

beforeAll(() => {
  if (!skipReason) target = startE2eTarget(process.env);
});

afterAll(async () => {
  await target?.stop();
});

e2e("no rules is refused, as nothing would run", async () => {
  const res = await sendDecide(target, [], actions.submitOrders);

  expect(res.status).toBe(400);
  expect(((await res.json()) as { error: string }).error).toContain("at least one rule");
});

e2e("rules with review above block are refused with what is wrong", async () => {
  const backwards = [{ ...rules[0], thresholds: { block: 0.4, review: 0.9 } }];

  const res = await sendDecide(target, backwards, actions.submitOrders);

  expect(res.status).toBe(400);
  expect(((await res.json()) as { error: string }).error).toContain(
    "review must not be above block",
  );
});

e2e("two rules with the same id are refused", async () => {
  const res = await sendDecide(target, [...rules, ...rules], actions.submitOrders);

  expect(res.status).toBe(400);
  expect(((await res.json()) as { error: string }).error).toContain("duplicate rule id");
});

e2e("an action that is not an FDC3 activity is refused with what is wrong", async () => {
  const res = await sendDecide(target, rules, {
    kind: "raiseIntent",
    sourceAppId: "ai-portfolio-assistant",
  });

  expect(res.status).toBe(400);
  expect(((await res.json()) as { error: string }).error).toContain("intent");
});

e2e("the engine keeps no decisions: there is no route to read one back", async () => {
  const res = await target.request("/decisions/dec-nope");

  expect(res.status).toBe(404);
});

e2eWithKey("a wrong API key is 401", async () => {
  const res = await fetch(`${target.engineUrl}/decide`, {
    method: "POST",
    headers: { authorization: "Bearer wrong" },
    body: "{}",
  });

  expect(res.status).toBe(401);
});

// Clef failing: each runs its own in-process engine so the main target's Clef stays healthy.
async function decideWithBrokenClef(env: Record<string, string | undefined>) {
  const broken = startE2eTarget({ ...localEnv, ...env });
  try {
    return await decide(broken, rules, actions.submitOrders);
  } finally {
    await broken.stop();
  }
}

e2e("Clef unreachable means Review, never Allow, with the reason", async () => {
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
