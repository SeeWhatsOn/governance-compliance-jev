import { afterEach, expect, test } from "bun:test";
import { testOwnerEmail, type TestEngine } from "../../engine/start-test-engine.ts";
import type { RequirementDraft } from "../../rule-bundles/converter/llm-drafter.ts";
import type { Decision } from "./decision.ts";
import { checkGemaraDocument } from "../../write-rules/check-gemara/check-gemara.ts";
import {
  ar01,
  ar02,
  blockIntentsDraft,
  bundleId,
  chatDraft,
  chatRequirement,
  controlId,
  gemara,
  goodDrafts,
  post,
  startConverterEngine as start,
  stopConverterEngine,
  submit,
} from "../../rule-bundles/converter/converter-test-engine.ts";

// Seam A: Gemara in, approve, then send FDC3 activities to POST /decisions and check outcome and log.

afterEach(stopConverterEngine);

const agentApp = "ai-portfolio-assistant";
const humanApp = "oms-blotter";
const orderList = {
  type: "fdc3.orderList",
  orders: [{ type: "fdc3.order", id: { orderId: "o-1" } }],
};
const instrument = { type: "fdc3.instrument", id: { ticker: "VOD" } };

/** Submits the "never place orders" Gemara and approves version 1. */
async function startWithLiveRule(): Promise<TestEngine> {
  const { e } = await start(goodDrafts);
  await submit(e, gemara());
  expect((await post(e, `/rule-bundles/${bundleId}/versions/1/approve`, {})).status).toBe(200);
  return e;
}

/** An ar01 draft that lets agents through, so another requirement decides the outcome. */
function alwaysPassDraft(): RequirementDraft {
  const draft = blockIntentsDraft();
  draft.requirement.expression = "actor.type != 'agent' ? 'Not Applicable' : 'Passed'";
  draft.tests = draft.tests.map((t) => (t.expect === "Failed" ? { ...t, expect: "Passed" } : t));
  return draft;
}

/** Sends one raised intent to the engine and expects a decision back. */
async function raise(
  e: TestEngine,
  sourceAppId: string,
  intent: string,
  context: unknown,
): Promise<Decision> {
  return decided(
    await post(e, "/decisions", {
      kind: "raiseIntent",
      sourceAppId,
      intent,
      context,
      correlationId: "corr-1",
    }),
  );
}

/** The decision in a 200 response. */
async function decided(res: Response): Promise<Decision> {
  expect(res.status).toBe(200);
  return (await res.json()) as Decision;
}

test("agent raises demo.SubmitOrders gives Block", async () => {
  const e = await startWithLiveRule();

  const body = await raise(e, agentApp, "demo.SubmitOrders", orderList);

  expect(body).toMatchObject({
    outcome: "Block",
    engineId: "desk-1",
    correlationId: "corr-1",
    message: expect.stringContaining(controlId),
    actor: { appId: agentApp, type: "agent" },
    applied: [{ controlId, bundleId, version: 1, requirements: { [ar01]: "Failed" } }],
    evaluationLog: { metadata: { type: "EvaluationLog" }, result: "Failed" },
  });
  expect(body.decisionId).toEqual(expect.any(String));
});

test("agent raises ViewChart gives Approve: no live control governs it", async () => {
  const e = await startWithLiveRule();

  const body = await raise(e, agentApp, "ViewChart", instrument);

  expect(body).toMatchObject({
    outcome: "Approve",
    routedBy: "lookup",
    applied: [],
    evaluationLog: { result: "Not Applicable" },
  });
  expect(body.message).toContain("no live control governs ViewChart");
});

test("human raises demo.SubmitOrders gives Approve, with the requirement Not Applicable", async () => {
  const e = await startWithLiveRule();

  const body = await raise(e, humanApp, "demo.SubmitOrders", orderList);

  expect(body).toMatchObject({
    outcome: "Approve",
    actor: { appId: humanApp, type: "human" },
    applied: [{ controlId, version: 1, requirements: { [ar01]: "Not Applicable" } }],
    evaluationLog: { result: "Not Applicable" },
  });
});

test("actor type comes from the policy's agent app IDs, never from the caller", async () => {
  const e = await startWithLiveRule();

  const res = await post(e, "/decisions", {
    kind: "raiseIntent",
    sourceAppId: agentApp,
    intent: "demo.SubmitOrders",
    context: orderList,
    correlationId: "corr-2",
    actorType: "human",
    actor: { type: "human" },
  });

  expect(await decided(res)).toMatchObject({
    outcome: "Block",
    actor: { appId: agentApp, type: "agent" },
  });
});

test("approved v2 is used over v1, and v1 and the decision it made stay fetchable", async () => {
  // v2 sends blocked intents to review instead of blocking them.
  let drafts = 0;
  const { e } = await start(() => {
    drafts += 1;
    if (drafts === 1) return blockIntentsDraft();
    const draft = blockIntentsDraft();
    draft.requirement.expression =
      "actor.type != 'agent' ? 'Not Applicable' : (intent.name in policy.blocked_intents ? 'Needs Review' : 'Passed')";
    draft.tests = draft.tests.map((t) =>
      t.expect === "Failed" ? { ...t, expect: "Needs Review" } : t,
    );
    return draft;
  });
  await submit(e, gemara());
  await post(e, `/rule-bundles/${bundleId}/versions/1/approve`, {});
  const before = await raise(e, agentApp, "demo.SubmitOrders", orderList);

  await submit(e, gemara());
  expect((await post(e, `/rule-bundles/${bundleId}/versions/2/approve`, {})).status).toBe(200);
  const after = await raise(e, agentApp, "demo.SubmitOrders", orderList);

  expect(before).toMatchObject({ outcome: "Block", applied: [{ version: 1 }] });
  expect(after).toMatchObject({
    outcome: "Review",
    applied: [{ version: 2, requirements: { [ar01]: "Needs Review" } }],
  });
  expect((await e.request(`/engines/desk-1/rule-bundles/${bundleId}/versions/1`)).status).toBe(200);
  expect(
    await (await e.request(`/engines/desk-1/decisions/${before.decisionId}`)).json(),
  ).toMatchObject({
    outcome: "Block",
    applied: [{ version: 1 }],
  });
});

test("GET decisions/{decisionId} returns the decision and its log; an unknown ID is 404", async () => {
  const e = await startWithLiveRule();
  const first = await raise(e, agentApp, "demo.SubmitOrders", orderList);

  const fetched = await e.request(`/engines/desk-1/decisions/${first.decisionId}`);
  const missing = await e.request("/engines/desk-1/decisions/dec-nope");

  expect(fetched.status).toBe(200);
  expect(await fetched.json()).toEqual(first);
  expect(missing.status).toBe(404);
});

test("the evaluation log is valid Gemara v1.6.0 and traces the bundle, approver and routing", async () => {
  const e = await startWithLiveRule();

  const body = await raise(e, agentApp, "demo.SubmitOrders", orderList);

  expect(await checkGemaraDocument(body.evaluationLog)).toEqual([]);
  expect(body.evaluationLog).toMatchObject({
    metadata: { id: body.decisionId, "gemara-version": "1.6.0", author: { type: "Software" } },
    target: { id: agentApp, environment: "desk-1" },
    evaluations: [
      {
        name: controlId,
        result: "Failed",
        control: { "reference-id": `${controlId}-catalog`, "entry-id": controlId },
        "assessment-logs": [
          {
            requirement: { "reference-id": `${controlId}-catalog`, "entry-id": ar01 },
            plan: { "reference-id": `${controlId}-policy`, "entry-id": `ap-${controlId}-ar01` },
            result: "Failed",
            applicability: ["demo.SubmitOrders"],
            evidence: [
              {
                type: "RuleBundle",
                payload: {
                  bundleId,
                  version: 1,
                  approvedBy: testOwnerEmail,
                  routedBy: "lookup",
                  actor: { type: "agent" },
                },
              },
            ],
          },
        ],
      },
    ],
  });
});

test("logs for an ungoverned activity and an unknown one are valid Gemara too", async () => {
  const e = await startWithLiveRule();

  const ungoverned = await raise(e, agentApp, "ViewChart", instrument);
  const unknown = await raise(e, agentApp, "demo.Unheard", instrument);

  expect(await checkGemaraDocument(ungoverned.evaluationLog)).toEqual([]);
  expect(await checkGemaraDocument(unknown.evaluationLog)).toEqual([]);
});

test("an unknown intent gives Review", async () => {
  const e = await startWithLiveRule();

  const body = await raise(e, agentApp, "demo.Unheard", instrument);

  expect(body).toMatchObject({
    outcome: "Review",
    routedBy: null,
    applied: [],
    evaluationLog: { result: "Needs Review" },
  });
  expect(body.message).toContain("demo.Unheard is not a known intent");
});

test("a context with no FDC3 type is treated as unknown and gives Review", async () => {
  const e = await startWithLiveRule();

  const body = await raise(e, agentApp, "demo.SubmitOrders", { orders: [] });

  expect(body).toMatchObject({ outcome: "Review", applied: [] });
});

test("a broadcast is routed by its context type", async () => {
  const e = await startWithLiveRule();

  const res = await post(e, "/decisions", {
    kind: "broadcast",
    sourceAppId: agentApp,
    context: instrument,
    correlationId: "c",
  });

  expect(await decided(res)).toMatchObject({ outcome: "Approve", routedBy: "lookup", applied: [] });
});

test("a body that is not a decision request is 400", async () => {
  const e = await startWithLiveRule();

  const noIntent = await post(e, "/decisions", {
    kind: "raiseIntent",
    sourceAppId: agentApp,
    context: instrument,
    correlationId: "c",
  });
  const notJson = await e.request("/engines/desk-1/decisions", { method: "POST", body: "{" });

  expect(noIntent.status).toBe(400);
  expect(((await noIntent.json()) as { error: string }).error).toContain("intent");
  expect(notJson.status).toBe(400);
});

test("a requirement CEL cannot evaluate gives Review, never Approve", async () => {
  // The chat requirement needs Clef scores; with none supplied, CEL reports the missing input.
  const { e } = await start((request) =>
    request.requirement.id === ar01 ? alwaysPassDraft() : chatDraft(),
  );
  await submit(e, gemara([chatRequirement]));
  await post(e, `/rule-bundles/${bundleId}/versions/1/approve`, {});

  const body = await raise(e, agentApp, "demo.SubmitOrders", orderList);

  expect(body).toMatchObject({
    outcome: "Review",
    applied: [{ requirements: { [ar01]: "Passed", [ar02]: "Needs Review" } }],
  });
  expect(body.message).toContain("could not be evaluated");
});

test("an unapproved draft is not enforced", async () => {
  const { e } = await start(goodDrafts);
  await submit(e, gemara());

  const body = await raise(e, agentApp, "demo.SubmitOrders", orderList);

  // With nothing live, demo.SubmitOrders is not a known activity, and the agent app is not known as an agent.
  expect(body).toMatchObject({
    outcome: "Review",
    routedBy: null,
    applied: [],
    actor: { type: "human" },
  });
});
