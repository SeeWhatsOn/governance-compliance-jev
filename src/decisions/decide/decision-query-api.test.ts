import { afterEach, expect, test } from "bun:test";
import { testOwnerEmail, type TestEngine } from "../../engine/start-test-engine.ts";
import {
  bundleId,
  controlId,
  goodDrafts,
  post,
  startConverterEngine as start,
  stopConverterEngine,
  submit,
  gemara,
} from "../../rule-bundles/converter/converter-test-engine.ts";
import type { Decision } from "./decision.ts";

// Seam A: make decisions through POST /decisions, then query them with GET /decisions.

afterEach(stopConverterEngine);

const agentApp = "ai-portfolio-assistant";
const orderList = { type: "fdc3.orderList", orders: [] };
const instrument = { type: "fdc3.instrument", id: { ticker: "VOD" } };

/** A decision as GET /decisions lists it. */
type Listed = Omit<Decision, "evaluationLog">;
type QueryBody = { count: number; decisions: Listed[] };

/** Submits the "never place orders" Gemara and approves version 1. */
async function startWithLiveRule(): Promise<TestEngine> {
  const { e } = await start(goodDrafts);
  await submit(e, gemara());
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

/** One Block, one Approve and one Review, in that order. */
async function threeDecisions(
  e: TestEngine,
): Promise<{ block: Decision; approve: Decision; review: Decision }> {
  const block = await raise(e, "demo.SubmitOrders", orderList);
  const approve = await raise(e, "ViewChart", instrument);
  const review = await raise(e, "demo.Unheard", instrument);
  return { block, approve, review };
}

/** GET /decisions with a query string; expects 200. */
async function query(e: TestEngine, search = ""): Promise<QueryBody> {
  const res = await e.request(`/engines/desk-1/decisions${search}`);
  expect(res.status).toBe(200);
  return (await res.json()) as QueryBody;
}

const idsOf = (body: QueryBody) => body.decisions.map((d) => d.decisionId);

test("filter by outcome lists only decisions with that outcome", async () => {
  const e = await startWithLiveRule();
  const { block } = await threeDecisions(e);

  const body = await query(e, "?outcome=Block");

  expect(body.count).toBe(1);
  expect(idsOf(body)).toEqual([block.decisionId]);
});

test("filter by control lists decisions that evaluated it, including the engine's routing control", async () => {
  const e = await startWithLiveRule();
  const { block, review } = await threeDecisions(e);

  const governed = await query(e, "?controlId=apa-ctl-006-execute-prohibit");
  const routing = await query(e, "?controlId=engine-activity-routing");

  expect(idsOf(governed)).toEqual([block.decisionId]);
  // Activities no live control covers (here ViewChart and the unknown intent) are logged under the routing control.
  expect(idsOf(routing)).toContain(review.decisionId);
  expect(idsOf(routing)).not.toContain(block.decisionId);
});

test("filter by date range: from is inclusive, to is exclusive", async () => {
  const e = await startWithLiveRule();
  const first = await raise(e, "demo.SubmitOrders", orderList);
  await Bun.sleep(5);
  const second = await raise(e, "demo.SubmitOrders", orderList);

  const fromSecond = await query(e, `?from=${second.decidedAt}`);
  const toSecond = await query(e, `?to=${second.decidedAt}`);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const future = await query(e, `?from=${tomorrow}`);

  expect(idsOf(fromSecond)).toEqual([second.decisionId]);
  expect(idsOf(toSecond)).toEqual([first.decisionId]);
  expect(future).toEqual({ count: 0, decisions: [] });
});

test("filters combine: control, outcome and date range together", async () => {
  const e = await startWithLiveRule();
  const { block } = await threeDecisions(e);
  const from = block.decidedAt;
  const to = new Date(Date.now() + 1000).toISOString();

  const match = await query(
    e,
    `?controlId=apa-ctl-006-execute-prohibit&outcome=Block&from=${from}&to=${to}`,
  );
  const wrongOutcome = await query(
    e,
    `?controlId=apa-ctl-006-execute-prohibit&outcome=Review&from=${from}&to=${to}`,
  );

  expect(idsOf(match)).toEqual([block.decisionId]);
  expect(wrongOutcome.count).toBe(0);
});

test("no filter lists every decision oldest first, without evaluation logs", async () => {
  const e = await startWithLiveRule();
  const { block, approve, review } = await threeDecisions(e);

  const body = await query(e);

  expect(idsOf(body)).toEqual([block.decisionId, approve.decisionId, review.decisionId]);
  const { evaluationLog: _log, ...listed } = block;
  expect(body.decisions[0]).toEqual(listed);
  expect(body.decisions[0]).not.toHaveProperty("evaluationLog");
});

test("a fetched decision walks back to its control, policy, owner and approver", async () => {
  const e = await startWithLiveRule();
  const { block } = await threeDecisions(e);

  const [listed] = (await query(e, "?outcome=Block")).decisions;
  const fetched = (await (
    await e.request(`/engines/desk-1/decisions/${block.decisionId}`)
  ).json()) as Decision;

  expect(fetched.applied).toMatchObject([
    {
      controlId,
      bundleId,
      version: 1,
      catalog: { id: `${controlId}-catalog` },
      policy: { id: `${controlId}-policy` },
      owner: testOwnerEmail,
      approvedBy: testOwnerEmail,
      approvedAt: expect.any(String),
    },
  ]);
  expect(listed?.applied).toEqual(fetched.applied);
});

test("a bad outcome, date or unknown filter is 400", async () => {
  const e = await startWithLiveRule();

  for (const search of [
    "?outcome=Maybe",
    "?from=yesterday",
    "?to=2026-13-45",
    "?control=apa-ctl-006-execute-prohibit",
  ]) {
    const res = await e.request(`/engines/desk-1/decisions${search}`);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toEqual(expect.any(String));
  }
});
