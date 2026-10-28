import { expect, test } from "bun:test";
import {
  agent,
  broadcast,
  decision,
  decisionEvents,
  listener,
  raiseIntent,
  ruleSet,
  setup,
} from "./check-test-harness.ts";
import type { ReviewDetails } from "./review-hook.ts";
import { ENGINE_SETTINGS_KEY } from "../stored-settings.ts";

// Allow, Block and Review at the seam Sail uses, with a fake engine and a fake Sail instance.

test("Allow: the engine gets the rules and the activity, and the message goes on to Sail", async () => {
  const { wrapped, forwarded, posted, engineCalls } = setup({});

  await wrapped.receive(raiseIntent, agent);

  expect(engineCalls).toEqual([
    {
      url: "http://engine.test/decide",
      headers: expect.any(Headers),
      body: {
        rules: ruleSet("all", {}).file.rules.map((rule) => ({ ...rule, id: "all/ar01" })),
        activity: {
          kind: "raiseIntent",
          sourceAppId: "ai-portfolio-assistant",
          intent: "demo.SubmitOrders",
          targetAppId: "order-blotter",
          context: raiseIntent.payload.context,
          correlationId: "req-1",
        },
      },
    },
  ]);
  expect(engineCalls[0]?.headers.get("authorization")).toBe("Bearer dev-key");
  expect(forwarded).toEqual([raiseIntent]);
  expect(posted).toEqual([]);
});

test("Block: Sail never sees it, the sender gets an FDC3 error, and the reason goes out as jev.decision", async () => {
  const { wrapped, forwarded, posted, channelContexts } = setup({
    engine: () => Response.json(decision("Block", 0.94, "Blocked by ar01 (score 0.94).")),
  });

  await wrapped.receive(raiseIntent, agent);

  expect(forwarded).toEqual([]);
  expect(posted[0]).toEqual({
    to: agent,
    message: {
      type: "raiseIntentResponse",
      meta: { responseUuid: "uuid-1", requestUuid: "req-1", timestamp: expect.any(Date) },
      payload: { error: "IntentDeliveryFailed" },
    },
  });
  const reason = {
    type: "jev.decision",
    outcome: "Block",
    rule: "all/ar01",
    score: 0.94,
    message: "Blocked by ar01 (score 0.94).",
    correlationId: "req-1",
  };
  // Only the app listening for jev.decision on the sender's channel hears it.
  expect(decisionEvents(posted)).toEqual([
    {
      to: listener,
      message: {
        type: "broadcastEvent",
        meta: { eventUuid: "uuid-1", timestamp: expect.any(Date) },
        payload: { channelId: "fdc3.channel.1", context: reason },
      },
    },
  ]);
  expect(channelContexts).toEqual([{ channelId: "fdc3.channel.1", context: reason }]);
});

test("a blocked broadcast is refused with AccessDenied in a broadcastResponse", async () => {
  const { wrapped, forwarded, posted } = setup({
    engine: () => Response.json(decision("Block", 0.9, "Blocked by ar01 (score 0.90).")),
  });

  await wrapped.receive(broadcast, agent);

  expect(forwarded).toEqual([]);
  expect(posted[0]?.message).toMatchObject({
    type: "broadcastResponse",
    meta: { requestUuid: "req-2" },
    payload: { error: "AccessDenied" },
  });
});

const reviewDecision = () => Response.json(decision("Review", 0.6, "Review: ar01 (score 0.60)."));

test("Review: the host's reviewer sees the rule and the action, and Allow sends it on", async () => {
  const asked: ReviewDetails[] = [];
  const { wrapped, forwarded, posted } = setup({
    engine: reviewDecision,
    requestReview: async (details) => {
      asked.push(details);
      return { outcome: "Allow" };
    },
  });

  await wrapped.receive(raiseIntent, agent);

  expect(asked).toEqual([
    {
      ruleId: "all/ar01",
      score: 0.6,
      message: "Review: ar01 (score 0.60).",
      activity: expect.objectContaining({ kind: "raiseIntent", intent: "demo.SubmitOrders" }),
      deadline: expect.any(Number),
    },
  ]);
  expect(forwarded).toEqual([raiseIntent]);
  expect(posted).toEqual([]);
});

test("Review: the reviewer is told when the check's deadline passes, so the host can close its dialog", async () => {
  const asked: ReviewDetails[] = [];
  const { wrapped } = setup({
    engine: reviewDecision,
    requestReview: async (details) => {
      asked.push(details);
      return { outcome: "Allow" };
    },
    deadlineMs: 5_000,
  });
  const before = Date.now();

  await wrapped.receive(raiseIntent, agent);

  expect(asked[0]?.deadline).toBeGreaterThanOrEqual(before + 5_000);
  expect(asked[0]?.deadline).toBeLessThanOrEqual(Date.now() + 5_000);
});

test("Review: the reviewer's Block refuses it, with their note in the reason", async () => {
  const { wrapped, forwarded, posted } = setup({
    engine: reviewDecision,
    requestReview: async () => ({ outcome: "Block", note: "Not during market close." }),
  });

  await wrapped.receive(raiseIntent, agent);

  expect(forwarded).toEqual([]);
  expect(decisionEvents(posted)[0]?.message.payload).toMatchObject({
    context: {
      rule: "all/ar01",
      message: "Review: ar01 (score 0.60). Blocked in review. Not during market close.",
    },
  });
});

test("Review without a host hook is Block", async () => {
  const { wrapped, forwarded, posted } = setup({ engine: reviewDecision });

  await wrapped.receive(raiseIntent, agent);

  expect(forwarded).toEqual([]);
  expect(posted[0]?.message.payload).toEqual({ error: "IntentDeliveryFailed" });
  expect(decisionEvents(posted)[0]?.message.payload).toMatchObject({
    context: { message: "Review: ar01 (score 0.60). Blocked: Sail has no review step." },
  });
});

test("Review with no answer before the deadline is Block, review timed out", async () => {
  const { wrapped, forwarded, posted } = setup({
    engine: reviewDecision,
    requestReview: () => new Promise(() => {}),
    deadlineMs: 20,
  });

  await wrapped.receive(raiseIntent, agent);

  expect(forwarded).toEqual([]);
  expect(decisionEvents(posted)[0]?.message.payload).toMatchObject({
    context: { message: "Review: ar01 (score 0.60). Blocked: review timed out." },
  });
});

test("an engine that can't be reached is Review, so the reviewer decides, with no rule or score", async () => {
  const asked: ReviewDetails[] = [];
  const { wrapped, forwarded } = setup({
    engine: () => Promise.reject(new TypeError("fetch failed")),
    requestReview: async (details) => {
      asked.push(details);
      return { outcome: "Allow" };
    },
  });

  await wrapped.receive(raiseIntent, agent);

  // No rule scored, so the reviewer gets no rule id or score rather than "" and 0.
  expect(asked).toEqual([
    {
      message: "Engine unreachable: fetch failed.",
      activity: expect.objectContaining({ kind: "raiseIntent" }),
      deadline: expect.any(Number),
    },
  ]);
  expect(forwarded).toEqual([raiseIntent]);
});

test("an engine error reply with no review hook is Block", async () => {
  const { wrapped, forwarded, posted } = setup({
    engine: () => Response.json({ error: "Bad decision request." }, { status: 400 }),
  });

  await wrapped.receive(broadcast, agent);

  expect(forwarded).toEqual([]);
  expect(decisionEvents(posted)[0]?.message.payload).toMatchObject({
    context: { rule: null, score: null },
  });
});

// Every failure still goes to Review, but the reason says what to fix.
test.each([
  [
    400,
    { error: "Bad decision request. rules.0.thresholds: review must not be above block" },
    "Engine refused the rules: Bad decision request. rules.0.thresholds: review must not be above block.",
  ],
  [401, { error: "Missing or wrong API key" }, "API key rejected: check it in the settings."],
  [403, { error: "Forbidden" }, "API key rejected: check it in the settings."],
  [404, { error: "Not found" }, "Engine error: HTTP 404."],
  [500, { error: "boom" }, "Engine error: HTTP 500."],
])(
  "an HTTP %i reply goes to Review with a reason that says what to fix",
  async (status, body, reason) => {
    const asked: ReviewDetails[] = [];
    const { wrapped } = setup({
      engine: () => Response.json(body, { status }),
      requestReview: async (details) => {
        asked.push(details);
        return { outcome: "Allow" };
      },
    });

    await wrapped.receive(raiseIntent, agent);

    expect(asked[0]?.message).toBe(reason);
  },
);

test("an engine slower than the deadline is cut off, and with no time left to review, blocked", async () => {
  let signal: AbortSignal | undefined;
  let reviews = 0;
  const { wrapped, forwarded, posted } = setup({
    // Like `fetch`, the fake gives up when the request is aborted.
    engine: (init) =>
      new Promise((_resolve, reject) => {
        signal = init?.signal ?? undefined;
        signal?.addEventListener("abort", () => reject(signal?.reason));
      }),
    requestReview: () => {
      reviews += 1;
      return new Promise(() => {});
    },
    deadlineMs: 20,
  });

  await wrapped.receive(raiseIntent, agent);

  expect(signal?.aborted).toBe(true);
  // The deadline has passed, so no reviewer is asked a question no answer can reach in time.
  expect(reviews).toBe(0);
  expect(forwarded).toEqual([]);
  expect(decisionEvents(posted)[0]?.message.payload).toMatchObject({
    context: { message: "Engine unreachable: no answer within 20 ms. Blocked: review timed out." },
  });
});

test("with no engine settings saved, the check still runs and sends no API key", async () => {
  const { wrapped, forwarded, engineCalls, stored } = setup({});
  delete stored[ENGINE_SETTINGS_KEY];

  await wrapped.receive(raiseIntent, agent);

  expect(engineCalls).toHaveLength(1);
  expect(engineCalls[0]?.headers.has("authorization")).toBe(false);
  expect(forwarded).toEqual([raiseIntent]);
});

test("a blank API key sends no Authorization header", async () => {
  const { wrapped, engineCalls, stored } = setup({});
  stored[ENGINE_SETTINGS_KEY] = { apiKey: "" };

  await wrapped.receive(raiseIntent, agent);

  expect(engineCalls[0]?.headers.has("authorization")).toBe(false);
});
