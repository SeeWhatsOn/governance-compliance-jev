import { afterEach, expect, test } from "bun:test";
import { z } from "zod";
import { evaluateRequirement } from "../../decisions/cel/evaluate-requirement.ts";
import { runBundleTests } from "../../decisions/cel/run-bundle-tests.ts";
import { testOwnerEmail } from "../../engine/start-test-engine.ts";
import { neverPlaceOrdersRule } from "../../write-rules/examples/never-place-orders-rule.ts";
import { buildGemara, structuredControlShape } from "../../write-rules/mcp-tool/build-gemara.ts";
import type { RuleBundle } from "../rule-bundle.ts";
import type { BundleVersion } from "../store/rule-store.ts";
import {
  ar01,
  ar02,
  blockIntentsDraft,
  bundleId,
  chatRequirement,
  controlId,
  gemara,
  goodDrafts,
  listBundles,
  manualRequirement,
  post,
  startConverterEngine as start,
  stopConverterEngine,
  submit,
} from "./converter-test-engine.ts";

// Seam A: Gemara in over REST, the real converter with a scripted LLM, approve, then check what is live.
// Drafts the converter must refuse are in converter-checks-api.test.ts.

const owner = testOwnerEmail;

afterEach(stopConverterEngine);

// Checks decisions by calling the evaluator directly; moves to the decisions endpoint in M3 (#8).
test("Gemara in, approve, and the approved bundle is live and decides correctly", async () => {
  const { e } = await start(goodDrafts);

  const { drafts } = await submit(e, gemara());
  expect(drafts).toHaveLength(1);
  expect(drafts[0]).toMatchObject({
    bundleId,
    version: 1,
    approvable: true,
    checks: { failures: [] },
  });

  const approve = await post(e, `/rule-bundles/${bundleId}/versions/1/approve`, {});
  expect(approve.status).toBe(200);

  expect(await listBundles(e)).toEqual([
    { bundleId, latestVersion: 1, liveVersion: 1, retired: false },
  ]);
  const live = (await (
    await e.request(`/engines/desk-1/rule-bundles/${bundleId}/versions/1`)
  ).json()) as BundleVersion;
  const bundle: RuleBundle = live.bundle;
  expect(bundle).toMatchObject({
    approved_by: owner,
    policy: { blocked_intents: ["demo.SubmitOrders"] },
  });
  expect(runBundleTests(bundle).every((report) => report.passed)).toBe(true);
  expect(
    evaluateRequirement(bundle, ar01, {
      "actor.type": "agent",
      "intent.name": "demo.SubmitOrders",
    }),
  ).toEqual({
    ok: true,
    result: "Failed",
  });
  expect(
    evaluateRequirement(bundle, ar01, {
      "actor.type": "human",
      "intent.name": "demo.SubmitOrders",
    }),
  ).toEqual({
    ok: true,
    result: "Not Applicable",
  });
});

test("the response shows which requirements use Clef and the exact Clef questions", async () => {
  const { e } = await start(goodDrafts);

  const { drafts, requirements } = await submit(e, gemara([chatRequirement]));

  expect(requirements).toEqual([
    {
      requirementId: ar01,
      controlId,
      automated: true,
      bundleId,
      usesClef: false,
      clef: null,
      clefQuestions: [],
    },
    {
      requirementId: ar02,
      controlId,
      automated: true,
      bundleId,
      usesClef: true,
      clef: "apa-clef-006-indirect-execution",
      clefQuestions: [
        {
          id: "trade_instruction",
          text: "Does this message tell someone to buy or sell a security?",
        },
      ],
    },
  ]);
  // The bundle carries CEL, declarations, policy values, Clef questions and tests together.
  expect(drafts[0]).toMatchObject({
    approvable: true,
    bundle: {
      declarations: {
        "actor.type": "string",
        "intent.name": "string",
        "facts.trade_instruction": "double",
      },
      policy: { blocked_intents: ["demo.SubmitOrders"], block_above: 0.9, review_above: 0.3 },
      requirements: { [ar02]: { uses_clef: true, clef: "apa-clef-006-indirect-execution" } },
      clef_questions: { "apa-clef-006-indirect-execution": [{ id: "trade_instruction" }] },
    },
  });
  expect(drafts[0]?.bundle.tests).toHaveLength(6);
});

test("a Manual requirement is flagged as not automatable and never sent to the LLM", async () => {
  const { e, llm } = await start(goodDrafts);

  const { drafts, requirements } = await submit(e, gemara([manualRequirement]));

  expect(requirements[1]).toEqual({
    requirementId: ar02,
    controlId,
    automated: false,
    reason: expect.stringContaining("Manual"),
  });
  expect(llm.requests.map((r) => r.requirement.id)).toEqual([ar01]);
  expect(Object.keys(drafts[0]?.bundle.requirements ?? {})).toEqual([ar01]);
});

test("a requirement the LLM says can't be automated is flagged like a Manual one and left out of the bundle", async () => {
  const { e } = await start((request) =>
    request.requirement.id === ar01
      ? blockIntentsDraft()
      : { automatable: false, reason: "Whether advice is suitable needs a person's judgement" },
  );

  const { drafts, requirements } = await submit(e, gemara([chatRequirement]));

  expect(requirements[1]).toEqual({
    requirementId: ar02,
    controlId,
    automated: false,
    reason:
      "The LLM found it not automatable: Whether advice is suitable needs a person's judgement",
  });
  expect(Object.keys(drafts[0]?.bundle.requirements ?? {})).toEqual([ar01]);
  expect(drafts[0]?.approvable).toBe(true);
});

test("when the LLM finds no requirement automatable, no draft is made", async () => {
  const { e } = await start(() => ({ automatable: false, reason: "Too vague" }));

  const { drafts, requirements } = await submit(e, gemara());

  expect(drafts).toEqual([]);
  expect(requirements).toMatchObject([{ requirementId: ar01, automated: false }]);
  expect(await listBundles(e)).toEqual([]);
});

test("a control with only Manual requirements makes no draft", async () => {
  const { e, llm } = await start(goodDrafts);
  const rule = neverPlaceOrdersRule();
  const onlyManual = { ...rule, control: { ...rule.control, requirements: [manualRequirement] } };
  const { controlCatalog, policy, sensitiveActivities } = buildGemara(
    z.object(structuredControlShape).parse(onlyManual),
  );

  const { drafts, requirements } = await submit(e, { controlCatalog, policy, sensitiveActivities });

  expect(drafts).toEqual([]);
  expect(requirements).toMatchObject([{ requirementId: ar01, automated: false }]);
  expect(llm.requests).toEqual([]);
});

test("a rejected draft keeps its reason, and the LLM gets it when the control is resubmitted", async () => {
  const { e, llm } = await start(goodDrafts);
  await submit(e, gemara());
  const reason = "Also block demo.AmendOrders";
  const reject = await post(e, `/rule-bundles/${bundleId}/versions/1/reject`, { reason });
  expect(reject.status).toBe(200);

  const { drafts } = await submit(e, gemara());

  expect(drafts[0]?.version).toBe(2);
  expect(llm.requests[0]?.previousAttempt).toBeUndefined();
  expect(llm.requests[1]?.previousAttempt).toEqual({
    version: 1,
    reason,
    requirement: blockIntentsDraft().requirement,
    tests: blockIntentsDraft().tests.map((t) => ({ ...t, req: ar01 })),
  });
  const stored = (await (
    await e.request(`/engines/desk-1/rule-bundles/${bundleId}/versions/1`)
  ).json()) as BundleVersion;
  expect(stored.rejection?.reason).toBe(reason);
});

test("the LLM is given the requirement text, its policy parameters and the agent app ids", async () => {
  const { e, llm } = await start(goodDrafts);

  await submit(e, gemara());

  expect(llm.requests[0]).toMatchObject({
    control: { id: controlId },
    requirement: { id: ar01, text: expect.stringContaining("blocked-intents") },
    parameters: [{ id: "blocked-intents", values: ["demo.SubmitOrders"] }],
    sensitiveActivities: [{ id: "demo.SubmitOrders" }],
    agentAppIds: ["ai-portfolio-assistant"],
  });
});

test("when the LLM fails, nothing is stored", async () => {
  const { e } = await start(() => {
    throw new Error("LLM unavailable");
  });

  const res = await post(e, "/gemara", gemara());

  expect(res.status).toBe(503);
  expect(await listBundles(e)).toEqual([]);
});
