import { afterEach, expect, test } from "bun:test";
import {
  otherApiKey,
  startTestEngine,
  testApiKey,
  testOwnerEmail,
  type TestEngine,
} from "../../engine/start-test-engine.ts";
import type { BundleSummary, NewDraft } from "./rule-store.ts";

// The owner as ingest reads it from the policy's `contacts.accountable[].email`.
const owner = testOwnerEmail;

let engine: TestEngine | undefined;

afterEach(async () => {
  await engine?.stop();
  engine = undefined;
});

/** A draft like the converter will hand to the store, trimmed from the spec's rule bundle shape. */
function draft(overrides: Partial<NewDraft> = {}): NewDraft {
  return {
    bundle: {
      id: "apa-rule-006",
      control: {
        "reference-id": "apa-ctl-006-execute-prohibit-catalog",
        "entry-id": "apa-ctl-006-execute-prohibit",
      },
      declarations: { "actor.type": "string", "intent.name": "string" },
      policy: { blocked_intents: ["demo.SubmitOrders"] },
      requirements: {
        "apa-ctl-006-execute-prohibit.ar01": {
          uses_clef: false,
          expression: "intent.name in policy.blocked_intents ? 'Failed' : 'Passed'",
        },
      },
      tests: [
        {
          name: "Agent raises SubmitOrders",
          req: "ar01",
          input: { "actor.type": "agent", "intent.name": "demo.SubmitOrders" },
          expect: "Failed",
        },
      ],
    },
    controlOwner: owner,
    approvable: true,
    ...overrides,
  };
}

async function start(): Promise<TestEngine> {
  engine = await startTestEngine({ engineId: "desk-1" });
  return engine;
}

test("a new draft is listed but has no live version", async () => {
  const e = await start();
  e.deps.ruleStore.addDraft(draft());

  const res = await e.request("/engines/desk-1/rule-bundles");

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    bundles: [{ bundleId: "apa-rule-006", latestVersion: 1, liveVersion: null, retired: false }],
  });
});

// The REST responses, typed for assertions. The shapes are what the tests check.
async function listBundles(e: TestEngine): Promise<BundleSummary[]> {
  const body = (await (await e.request("/engines/desk-1/rule-bundles")).json()) as {
    bundles: BundleSummary[];
  };
  return body.bundles;
}

async function liveBundleCount(e: TestEngine): Promise<number> {
  const body = (await (await e.request("/engines/desk-1")).json()) as { liveBundleCount: number };
  return body.liveBundleCount;
}

/** POSTs as the caller behind `apiKey` (the control owner by default). */
function post(e: TestEngine, path: string, body: unknown, apiKey = testApiKey): Promise<Response> {
  return e.request(`/engines/desk-1${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
}

test("one version is returned in full, with no approval yet", async () => {
  const e = await start();
  const given = draft();
  e.deps.ruleStore.addDraft(given);

  const res = await e.request("/engines/desk-1/rule-bundles/apa-rule-006/versions/1");

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    bundleId: "apa-rule-006",
    version: 1,
    status: "draft",
    controlOwner: owner,
    approvable: true,
    createdAt: expect.any(String),
    bundle: { ...given.bundle, version: 1 },
    approval: null,
    rejection: null,
    retirement: null,
  });
});

test("an unknown bundle or version returns 404", async () => {
  const e = await start();
  e.deps.ruleStore.addDraft(draft());

  const paths = [
    "/rule-bundles/nope/versions/1",
    "/rule-bundles/apa-rule-006/versions/2",
    "/rule-bundles/apa-rule-006/versions/x",
  ];
  const statuses = await Promise.all(
    paths.map(async (p) => (await e.request(`/engines/desk-1${p}`)).status),
  );

  expect(statuses).toEqual([404, 404, 404]);
});

test("the control owner approves a draft: approver and time are recorded and it goes live", async () => {
  const e = await start();
  e.deps.ruleStore.addDraft(draft());

  const res = await post(e, "/rule-bundles/apa-rule-006/versions/1/approve", {});

  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({
    status: "live",
    approval: { approvedBy: owner, approvedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) },
    bundle: { id: "apa-rule-006", version: 1, approved_by: owner, approved_at: expect.any(String) },
  });
  expect(await listBundles(e)).toEqual([
    { bundleId: "apa-rule-006", latestVersion: 1, liveVersion: 1, retired: false },
  ]);
  expect(await liveBundleCount(e)).toBe(1);
});

test("anyone but the control owner gets 403 and nothing goes live, even naming the owner in the body", async () => {
  const e = await start();
  e.deps.ruleStore.addDraft(draft());

  // The approver is the API key's email; a body field can't claim to be someone else.
  const res = await post(
    e,
    "/rule-bundles/apa-rule-006/versions/1/approve",
    { approvedBy: owner },
    otherApiKey,
  );

  expect(res.status).toBe(403);
  const version = await (
    await e.request("/engines/desk-1/rule-bundles/apa-rule-006/versions/1")
  ).json();
  expect(version).toMatchObject({ status: "draft", approval: null });
});

test("the owner match ignores email case", async () => {
  engine = await startTestEngine({
    engineId: "desk-1",
    apiKeys: [{ email: "CIO@Example.com", key: testApiKey }],
  });
  engine.deps.ruleStore.addDraft(draft());

  const res = await post(engine, "/rule-bundles/apa-rule-006/versions/1/approve", {});

  expect(res.status).toBe(200);
});

test("approve needs no body", async () => {
  const e = await start();
  e.deps.ruleStore.addDraft(draft());

  const res = await e.request("/engines/desk-1/rule-bundles/apa-rule-006/versions/1/approve", {
    method: "POST",
  });

  expect(res.status).toBe(200);
});

test("a draft that failed its compile or test checks can't be approved", async () => {
  const e = await start();
  e.deps.ruleStore.addDraft(draft({ approvable: false }));

  const res = await post(e, "/rule-bundles/apa-rule-006/versions/1/approve", {});

  expect(res.status).toBe(409);
});

test("approve re-runs compile and tests on the stored bundle, so a draft marked approvable that fails them gets 409", async () => {
  const e = await start();
  const given = draft();
  const failingTest = { ...given.bundle.tests[0]!, expect: "Passed" as const };
  e.deps.ruleStore.addDraft({ ...given, bundle: { ...given.bundle, tests: [failingTest] } });
  e.deps.ruleStore.addDraft({
    ...given,
    bundle: {
      ...given.bundle,
      requirements: {
        r1: { uses_clef: false, expression: "actor.role == 'x' ? 'Failed' : 'Passed'" },
      },
      tests: [],
    },
  });

  const failsTests = await post(e, "/rule-bundles/apa-rule-006/versions/1/approve", {});
  const failsCompile = await post(e, "/rule-bundles/apa-rule-006/versions/2/approve", {});

  expect([failsTests.status, failsCompile.status]).toEqual([409, 409]);
  expect((await listBundles(e))[0]?.liveVersion).toBeNull();
});

test("approving v2 makes v2 live; v1 stays fetchable and can't be approved again", async () => {
  const e = await start();
  e.deps.ruleStore.addDraft(draft());
  await post(e, "/rule-bundles/apa-rule-006/versions/1/approve", {});
  const v2 = e.deps.ruleStore.addDraft(draft());

  const beforeV2 = await listBundles(e);
  const approved = await post(e, "/rule-bundles/apa-rule-006/versions/2/approve", {});
  const again = await post(e, "/rule-bundles/apa-rule-006/versions/1/approve", {});

  expect(v2.version).toBe(2);
  expect(beforeV2[0]).toMatchObject({ latestVersion: 2, liveVersion: 1 });
  expect(approved.status).toBe(200);
  expect(again.status).toBe(409);
  expect((await listBundles(e))[0]).toMatchObject({ latestVersion: 2, liveVersion: 2 });
  const v1 = await (await e.request("/engines/desk-1/rule-bundles/apa-rule-006/versions/1")).json();
  expect(v1).toMatchObject({ status: "superseded", approval: {} });
});

test("an old draft can't be approved over a newer live version", async () => {
  const e = await start();
  e.deps.ruleStore.addDraft(draft());
  e.deps.ruleStore.addDraft(draft());
  await post(e, "/rule-bundles/apa-rule-006/versions/2/approve", {});

  const res = await post(e, "/rule-bundles/apa-rule-006/versions/1/approve", {});

  expect(res.status).toBe(409);
});

test("the owner rejects a draft with a reason; it never goes live", async () => {
  const e = await start();
  e.deps.ruleStore.addDraft(draft());

  const noReason = await post(e, "/rule-bundles/apa-rule-006/versions/1/reject", {});
  const notOwner = await post(
    e,
    "/rule-bundles/apa-rule-006/versions/1/reject",
    { reason: "nah" },
    otherApiKey,
  );
  const res = await post(e, "/rule-bundles/apa-rule-006/versions/1/reject", {
    reason: "Too broad",
  });
  const approveAfter = await post(e, "/rule-bundles/apa-rule-006/versions/1/approve", {});

  expect([noReason.status, notOwner.status, res.status, approveAfter.status]).toEqual([
    400, 403, 200, 409,
  ]);
  expect(await res.json()).toMatchObject({
    status: "rejected",
    rejection: { rejectedBy: owner, reason: "Too broad", rejectedAt: expect.any(String) },
  });
});

test("retiring stops enforcement but keeps every version", async () => {
  const e = await start();
  e.deps.ruleStore.addDraft(draft());
  await post(e, "/rule-bundles/apa-rule-006/versions/1/approve", {});

  const notOwner = await post(e, "/rule-bundles/apa-rule-006/retire", {}, otherApiKey);
  const res = await post(e, "/rule-bundles/apa-rule-006/retire", { reason: "Policy withdrawn" });
  const twice = await e.request("/engines/desk-1/rule-bundles/apa-rule-006/retire", {
    method: "POST",
  });

  expect([notOwner.status, res.status, twice.status]).toEqual([403, 200, 409]);
  expect(await listBundles(e)).toEqual([
    { bundleId: "apa-rule-006", latestVersion: 1, liveVersion: null, retired: true },
  ]);
  const v1 = await (await e.request("/engines/desk-1/rule-bundles/apa-rule-006/versions/1")).json();
  expect(v1).toMatchObject({
    status: "retired",
    approval: {},
    retirement: { retiredBy: owner, reason: "Policy withdrawn" },
  });
  expect(await liveBundleCount(e)).toBe(0);
});

test("retiring an unknown bundle returns 404", async () => {
  const e = await start();

  const res = await post(e, "/rule-bundles/nope/retire", {});

  expect(res.status).toBe(404);
});

test("a draft without a bundle id, control ref or owner is refused and nothing is stored", async () => {
  const e = await start();
  const good = draft();

  expect(() => e.deps.ruleStore.addDraft({ ...good, bundle: { ...good.bundle, id: "" } })).toThrow(
    "bundle id",
  );
  expect(() =>
    e.deps.ruleStore.addDraft({
      ...good,
      bundle: { ...good.bundle, control: { "reference-id": "x", "entry-id": "" } },
    }),
  ).toThrow("control");
  expect(() => e.deps.ruleStore.addDraft({ ...good, controlOwner: " " })).toThrow("owner");
  expect(await listBundles(e)).toEqual([]);
});
