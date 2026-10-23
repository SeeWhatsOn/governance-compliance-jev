import { afterEach, expect, test } from "bun:test";
import { startTestEngine, type TestEngine } from "../../engine/start-test-engine.ts";
import { neverPlaceOrdersRule } from "../../write-rules/examples/never-place-orders-rule.ts";
import { z } from "zod";
import { buildGemara, structuredControlShape } from "../../write-rules/mcp-tool/build-gemara.ts";
import type { BundleSummary } from "../store/rule-store.ts";

let engine: TestEngine | undefined;

afterEach(async () => {
  await engine?.stop();
  engine = undefined;
});

async function start(): Promise<TestEngine> {
  engine = await startTestEngine({ engineId: "desk-1" });
  return engine;
}

type Doc = Record<string, Record<string, unknown>>;

/** The three documents the scaffold tool returns for "never place orders", as plain JSON to edit. */
function validGemara(): { controlCatalog: Doc; policy: Doc; sensitiveActivities: Doc } {
  const { controlCatalog, policy, sensitiveActivities } = buildGemara(
    // Parse to fill defaults (e.g. requirement mode), as the MCP tool does.
    z.object(structuredControlShape).parse(neverPlaceOrdersRule()),
  );
  return structuredClone({ controlCatalog, policy, sensitiveActivities }) as {
    controlCatalog: Doc;
    policy: Doc;
    sensitiveActivities: Doc;
  };
}

function submit(e: TestEngine, body: unknown): Promise<Response> {
  return e.request("/engines/desk-1/gemara", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function listBundles(e: TestEngine): Promise<BundleSummary[]> {
  const body = (await (await e.request("/engines/desk-1/rule-bundles")).json()) as {
    bundles: BundleSummary[];
  };
  return body.bundles;
}

test("valid Gemara becomes a draft bundle owned by the policy's accountable person", async () => {
  const e = await start();

  const res = await submit(e, validGemara());

  expect(res.status).toBe(201);
  const body = (await res.json()) as { drafts: unknown[] };
  // The test engine's fake converter drafts one bundle per control.
  expect(body.drafts).toHaveLength(1);
  expect(body.drafts[0]).toMatchObject({
    bundleId: "apa-ctl-006-execute-prohibit-rule",
    version: 1,
    status: "draft",
    controlOwner: "cio@example.com",
    approvable: true,
    bundle: {
      control: {
        "reference-id": "apa-ctl-006-execute-prohibit-catalog",
        "entry-id": "apa-ctl-006-execute-prohibit",
      },
      tests: [{ req: "ar01" }],
    },
  });
  expect(await listBundles(e)).toEqual([
    {
      bundleId: "apa-ctl-006-execute-prohibit-rule",
      latestVersion: 1,
      liveVersion: null,
      retired: false,
    },
  ]);
});

test("the draft keeps a link to the Gemara it came from", async () => {
  const e = await start();
  const gemara = validGemara();
  await submit(e, gemara);

  const res = await e.request(
    "/engines/desk-1/rule-bundles/apa-ctl-006-execute-prohibit-rule/versions/1/gemara",
  );

  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ documents: gemara });
});

test("resubmitting makes the next draft version, each with its own source", async () => {
  const e = await start();
  await submit(e, validGemara());
  const changed = validGemara();
  changed.policy.metadata = { ...changed.policy.metadata, description: "Second edition" };

  const res = await submit(e, changed);

  expect(res.status).toBe(201);
  expect(((await res.json()) as { drafts: { version: number }[] }).drafts[0]?.version).toBe(2);
  const source = await e.request(
    "/engines/desk-1/rule-bundles/apa-ctl-006-execute-prohibit-rule/versions/2/gemara",
  );
  expect(await source.json()).toMatchObject({
    documents: { policy: { metadata: { description: "Second edition" } } },
  });
});

test("Gemara that fails the schema is rejected with field paths and never becomes a rule", async () => {
  const e = await start();
  const gemara = validGemara();
  const catalog = {
    ...gemara.controlCatalog,
    metadata: { ...gemara.controlCatalog.metadata, type: "Nonsense" },
  };

  const res = await submit(e, { ...gemara, controlCatalog: catalog });

  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({
    errors: [{ document: "controlCatalog", path: "metadata.type", message: expect.any(String) }],
  });
  expect(await listBundles(e)).toEqual([]);
});

test("a wrong Gemara version is rejected", async () => {
  const e = await start();
  const gemara = validGemara();
  const policy = {
    ...gemara.policy,
    metadata: { ...gemara.policy.metadata, "gemara-version": "1.5.0" },
  };

  const res = await submit(e, { ...gemara, policy });

  expect(res.status).toBe(400);
  const { errors } = (await res.json()) as { errors: { document: string; path: string }[] };
  expect(errors).toContainEqual(
    expect.objectContaining({ document: "policy", path: "metadata.gemara-version" }),
  );
  expect(await listBundles(e)).toEqual([]);
});

test("missing documents and non-JSON bodies are rejected", async () => {
  const e = await start();

  const missing = await submit(e, { policy: validGemara().policy });
  const notJson = await submit(e, "not json");

  expect(missing.status).toBe(400);
  expect(
    ((await missing.json()) as { errors: { document: string }[] }).errors.map(
      (err) => err.document,
    ),
  ).toEqual(["controlCatalog", "sensitiveActivities"]);
  expect(notJson.status).toBe(400);
  expect(await listBundles(e)).toEqual([]);
});

test("a policy with no accountable email is rejected, since no one could approve the draft", async () => {
  const e = await start();
  const gemara = validGemara();
  const policy = {
    ...gemara.policy,
    contacts: { ...gemara.policy.contacts, accountable: [{ name: "Chief Investment Officer" }] },
  };

  const res = await submit(e, { ...gemara, policy });

  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({
    errors: [{ document: "policy", path: "contacts.accountable", message: expect.any(String) }],
  });
  expect(await listBundles(e)).toEqual([]);
});

test("when the converter fails, nothing is stored", async () => {
  engine = await startTestEngine({
    engineId: "desk-1",
    deps: {
      async convertGemara() {
        throw new Error("LLM unavailable");
      },
    },
  });

  const res = await submit(engine, validGemara());

  expect(res.status).toBe(503);
  expect(await listBundles(engine)).toEqual([]);
});

test("ingest needs the API key", async () => {
  const e = await start();

  const res = await e.request("/engines/desk-1/gemara", {
    method: "POST",
    headers: { authorization: "Bearer wrong" },
  });

  expect(res.status).toBe(401);
});
