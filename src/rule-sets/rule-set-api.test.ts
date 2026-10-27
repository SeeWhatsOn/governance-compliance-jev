import { afterEach, expect, test } from "bun:test";
import catalog from "../write-rules/examples/gemara/min-ctl-006-control-catalog.json" with { type: "json" };
import policy from "../write-rules/examples/gemara/min-ctl-006-policy.json" with { type: "json" };
import { startTestEngine, testOwnerEmail, type TestEngine } from "../engine/start-test-engine.ts";

let engine: TestEngine | undefined;

afterEach(async () => {
  await engine?.stop();
  engine = undefined;
});

type Uploaded = { ruleSetId: string };

function upload(body: unknown): Promise<Response> {
  return engine!.request("/engines/test-engine/rule-sets", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

test("uploading Gemara saves its Jev rules under a new UUID and returns them", async () => {
  engine = await startTestEngine();

  const res = await upload({ name: "Portfolio assistant", documents: [catalog, policy] });

  expect(res.status).toBe(201);
  const body = await res.json();
  expect(body).toEqual({
    ruleSetId: expect.stringMatching(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    ),
    name: "Portfolio assistant",
    rules: [expect.objectContaining({ id: "apa-ctl-006-execute-prohibit.ar01" })],
    manual: [],
  });
});

test("a saved rule set reads back with who uploaded it and the Gemara it came from", async () => {
  engine = await startTestEngine();
  const { ruleSetId } = (await (await upload({ documents: [catalog, policy] })).json()) as Uploaded;

  const res = await engine.request(`/engines/test-engine/rule-sets/${ruleSetId}`);

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    id: ruleSetId,
    name: "Untitled rule set",
    createdAt: expect.any(String),
    createdBy: testOwnerEmail,
    rules: [expect.objectContaining({ id: "apa-ctl-006-execute-prohibit.ar01" })],
    manual: [],
    gemara: [catalog, policy],
  });
});

test("each upload is a new rule set, so a saved one never changes under a caller", async () => {
  engine = await startTestEngine();

  const first = (await (await upload({ documents: [catalog] })).json()) as Uploaded;
  const second = (await (await upload({ documents: [catalog] })).json()) as Uploaded;

  expect(first.ruleSetId).not.toBe(second.ruleSetId);
  expect(engine.deps.ruleSets.count()).toBe(2);
});

test("Gemara that breaks the schema is refused with the document index, path and message", async () => {
  engine = await startTestEngine();
  const broken = structuredClone(catalog);
  broken.metadata["gemara-version"] = "9.9.9";

  const res = await upload({ documents: [policy, broken] });

  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({
    errors: [{ document: 1, path: "metadata.gemara-version", message: expect.any(String) }],
  });
  expect(engine.deps.ruleSets.count()).toBe(0);
});

test("valid Gemara with nothing to convert is refused with the reason", async () => {
  engine = await startTestEngine();

  const res = await upload({ documents: [policy] });

  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({
    error: "Send at least one ControlCatalog: its assessment requirements become the rules",
  });
});

test("a body without a list of documents is refused", async () => {
  engine = await startTestEngine();

  const statuses = await Promise.all(
    [{}, { documents: [] }, { documents: ["not an object"] }, "nope"].map(
      async (body) => (await upload(body)).status,
    ),
  );

  expect(statuses).toEqual([400, 400, 400, 400]);
});

test("an unknown rule set id is 404", async () => {
  engine = await startTestEngine();

  const res = await engine.request(`/engines/test-engine/rule-sets/${crypto.randomUUID()}`);

  expect(res.status).toBe(404);
});
