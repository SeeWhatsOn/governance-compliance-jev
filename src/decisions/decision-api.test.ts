import { afterEach, expect, test } from "bun:test";
import { startTestEngine, type TestEngine } from "../engine/start-test-engine.ts";
import type { JevRule } from "../rule-sets/rule-set.ts";
import { createFakeClef, type FakeClefOptions } from "./clef/fake-clef.ts";
import type { Decision } from "./decide.ts";

const ruleId = "apa-ctl-006-execute-prohibit.ar01";

const ordersRule: JevRule = {
  id: ruleId,
  controlId: "apa-ctl-006-execute-prohibit",
  question: "Does this FDC3 action submit orders?",
  thresholds: { block: 0.8, review: 0.5 },
};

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

async function engineWithClef(clef: FakeClefOptions = {}) {
  const fake = createFakeClef(clef);
  engine = await startTestEngine({ deps: { clef: fake.clef } });
  return fake.calls;
}

function decide(body: unknown, init: RequestInit = {}): Promise<Response> {
  return engine!.request("/decide", {
    method: "POST",
    body: JSON.stringify(body),
    ...init,
  });
}

async function errorOf(res: Response): Promise<string> {
  return ((await res.json()) as { error: string }).error;
}

test("the middleware sends rules with an action and gets Block, the rule, its score and the rules hash", async () => {
  await engineWithClef({ scores: { [ruleId]: 0.94 } });

  const res = await decide({ rules: [ordersRule], activity: submitOrders });

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    decisionId: expect.stringMatching(/^dec-/),
    rulesHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
    outcome: "Block",
    message: `Blocked by ${ruleId} (score 0.94).`,
    correlationId: "corr-1",
    decidedAt: expect.any(String),
    clef: { model: "clef-fake", status: "answered" },
    rules: [{ ruleId, controlId: "apa-ctl-006-execute-prohibit", score: 0.94, outcome: "Block" }],
  });
});

test("an engine with no API key decides for a caller that sends none", async () => {
  engine = await startTestEngine({
    apiKey: null,
    deps: { clef: createFakeClef({ scores: { [ruleId]: 0.1 } }).clef },
  });

  const res = await decide(
    { rules: [ordersRule], activity: submitOrders },
    { headers: { authorization: "" } },
  );

  expect(res.status).toBe(200);
  expect(((await res.json()) as Decision).outcome).toBe("Allow");
});

test("a low score is Allow", async () => {
  await engineWithClef({ scores: { [ruleId]: 0.1 } });

  const decision = (await (
    await decide({ rules: [ordersRule], activity: submitOrders })
  ).json()) as Decision;

  expect(decision.outcome).toBe("Allow");
});

test("the rules hash is the sha256 of the rules as sent, so the same rules give the same hash", async () => {
  await engineWithClef({ scores: { [ruleId]: 0.1 } });
  const expected = `sha256:${new Bun.CryptoHasher("sha256").update(JSON.stringify([ordersRule])).digest("hex")}`;

  const first = (await (
    await decide({ rules: [ordersRule], activity: submitOrders })
  ).json()) as Decision;
  const other = { ...ordersRule, thresholds: { block: 0.9, review: 0.5 } };
  const second = (await (
    await decide({ rules: [other], activity: submitOrders })
  ).json()) as Decision;

  expect(first.rulesHash).toBe(expected);
  expect(second.rulesHash).not.toBe(expected);
});

test("Clef gets the rules' questions and the action, never the correlation id", async () => {
  const calls = await engineWithClef({ scores: { [ruleId]: 0.1 } });

  await decide({ rules: [ordersRule], activity: submitOrders });

  const { correlationId: _, ...state } = submitOrders;
  expect(calls).toEqual([{ state, questions: [{ id: ruleId, text: ordersRule.question }] }]);
});

test("Clef down means Review, with the reason in the decision", async () => {
  await engineWithClef({ mode: "fail" });

  const decision = (await (
    await decide({ rules: [ordersRule], activity: submitOrders })
  ).json()) as Decision;

  expect(decision.outcome).toBe("Review");
  expect(decision.clef).toEqual({
    model: "clef-fake",
    status: "unavailable",
    detail: "fake Clef is down",
  });
});

test("every decision is written to the log (stdout in production) as one JSON line, the same decision the caller gets", async () => {
  const lines: string[] = [];
  engine = await startTestEngine({
    deps: {
      clef: createFakeClef({ scores: { [ruleId]: 0.94 } }).clef,
      log: (line) => lines.push(line),
    },
  });

  const decision = (await (
    await decide({ rules: [ordersRule], activity: submitOrders })
  ).json()) as Decision;

  expect(lines).toHaveLength(1);
  expect(lines[0]).not.toContain("\n");
  expect(JSON.parse(lines[0]!)).toEqual(decision);
});

test("the engine keeps no decisions: there is no route to read one back", async () => {
  await engineWithClef({ scores: { [ruleId]: 0.1 } });
  const decision = (await (
    await decide({ rules: [ordersRule], activity: submitOrders })
  ).json()) as Decision;

  const res = await engine!.request(`/decisions/${decision.decisionId}`);

  expect(res.status).toBe(404);
});

test("an activity that is not an FDC3 activity is 400 with what is wrong", async () => {
  await engineWithClef();

  const res = await decide({
    rules: [ordersRule],
    activity: { kind: "raiseIntent", sourceAppId: "x" },
  });

  expect(res.status).toBe(400);
  expect(await errorOf(res)).toContain("activity.intent");
});

const badRules: [string, unknown, string][] = [
  ["missing", undefined, "rules"],
  ["empty", [], "at least one rule"],
  ["not a rule", [{ id: "x" }], "rules.0.question"],
  ["duplicate ids", [ordersRule, ordersRule], `duplicate rule id ${ruleId}`],
  [
    "a threshold above 1",
    [{ ...ordersRule, thresholds: { block: 1.5, review: 0.5 } }],
    "rules.0.thresholds.block",
  ],
  [
    "a threshold below 0",
    [{ ...ordersRule, thresholds: { block: 0.8, review: -0.1 } }],
    "rules.0.thresholds.review",
  ],
  [
    "review above block",
    [{ ...ordersRule, thresholds: { block: 0.5, review: 0.8 } }],
    "review must not be above block",
  ],
];

for (const [name, rules, says] of badRules) {
  test(`rules that are ${name} are 400 and say what is wrong`, async () => {
    const calls = await engineWithClef();

    const res = await decide({ rules, activity: submitOrders });

    expect(res.status).toBe(400);
    expect(await errorOf(res)).toContain(says);
    expect(calls).toEqual([]);
  });
}

test("the browser can call /decide: the preflight needs no key and answers allow CORS", async () => {
  await engineWithClef();

  const preflight = await fetch(`${engine!.baseUrl}/decide`, {
    method: "OPTIONS",
    headers: {
      origin: "https://sail.example",
      "access-control-request-method": "POST",
      "access-control-request-headers": "authorization, content-type",
    },
  });

  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
  expect(preflight.headers.get("access-control-allow-methods")).toContain("POST");
  expect(preflight.headers.get("access-control-allow-headers")).toContain("authorization");
});

test("every /decide answer carries CORS headers, refusals too, so the browser can read them", async () => {
  await engineWithClef({ scores: { [ruleId]: 0.1 } });
  const origin = { origin: "https://sail.example" };

  const ok = await decide({ rules: [ordersRule], activity: submitOrders }, { headers: origin });
  const bad = await decide({ rules: [], activity: submitOrders }, { headers: origin });
  const noKey = await decide(
    { rules: [ordersRule], activity: submitOrders },
    { headers: { ...origin, authorization: "Bearer wrong" } },
  );

  expect([ok.status, bad.status, noKey.status]).toEqual([200, 400, 401]);
  for (const res of [ok, bad, noKey])
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
});
