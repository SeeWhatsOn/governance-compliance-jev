import { afterAll, beforeAll, expect, test } from "bun:test";
import { z } from "zod";
import { createClefClient } from "../../src/decisions/clef/cloudflare-clef.ts";
import type { Decision } from "../../src/decisions/decide/decision.ts";
import type { BundleTestReport } from "../../src/decisions/cel/run-bundle-tests.ts";
import { chatMessageActivity } from "../../src/rule-bundles/converter/converter-test-engine.ts";
import type { BundleVersion } from "../../src/rule-bundles/store/rule-store.ts";
import { neverPlaceOrdersRule } from "../../src/write-rules/examples/never-place-orders-rule.ts";
import {
  structuredControlShape,
  type GemaraDocuments,
} from "../../src/write-rules/mcp-tool/build-gemara.ts";
import { closeClients, connect } from "../../src/write-rules/mcp-tool/mcp-test-client.ts";
import { e2eSkipReason, startE2eTarget, type E2eTarget } from "./e2e-target.ts";
import { startEngine } from "../../src/engine/start-engine.ts";

// e2e: the demo loop with the real LLM and the real Clef. A structured rule (what the Ten Factor skill
// hands over after the chat) is scaffolded by the MCP tool, converted, approved, then every seam A case
// from docs/spec.md runs against it. Run with `bun run test:e2e`; see README "Testing".
// Clef scores are the real model's, so the chat messages are picked to sit clearly in each band.
// Of the spec's 15 cases, "converter output that fails its own tests cannot be approved" is not here: a
// real LLM can't be made to write a failing test on demand. converter-checks-api.test.ts covers it.

const skipReason = e2eSkipReason(process.env);
if (skipReason) console.log(skipReason);
const e2e = test.skipIf(skipReason !== null);

const runId = Date.now().toString(36);
// A fresh control id per run, so a deployed engine's earlier runs never answer for this one.
const controlId = `apa-ctl-006-execute-prohibit-e2e-${runId}`;
const bundleId = `${controlId}-rule`;
const ar01 = `${controlId}.ar01`;
const ar02 = `${controlId}.ar02`;
const agentApp = "ai-portfolio-assistant";
const newAgentApp = "research-copilot";
const humanApp = "trader-blotter";
const instrument = { type: "fdc3.instrument", id: { ticker: "VOD" } };
const startedAt = Date.now();

let target: E2eTarget;
let gemaraV1: GemaraDocuments;
let draftV1: Draft;

type Draft = BundleVersion & {
  approvable: boolean;
  checks: { failures: string[]; tests: BundleTestReport[] };
};

/** The demo rule as the skill confirms it: no orders, no trade instructions in chat. */
function rule(agentAppIds: string[]) {
  const orders = neverPlaceOrdersRule();
  const [blockIntents] = orders.control.requirements;
  const parameter = (id: string, label: string, description: string, value: string) => ({
    id,
    label,
    description,
    values: [value],
  });
  const requirements = [
    {
      ...blockIntents!,
      parameters: [
        ...blockIntents!.parameters,
        parameter(
          "routing-confidence-above",
          "Routing confidence above",
          "How sure Clef must be before an unknown activity is treated as an order",
          "0.6",
        ),
      ],
    },
    {
      text: "The AI Portfolio Assistant MUST NOT tell anyone to buy or sell a security in a chat message. Messages scoring above block-above are blocked; above review-above they go to review.",
      appliesTo: chatMessageActivity,
      parameters: [
        parameter("block-above", "Block above", "Score above which a message is blocked", "0.8"),
        parameter("review-above", "Review above", "Score above which a message is reviewed", "0.3"),
      ],
    },
  ];
  return z.object(structuredControlShape).parse({
    ...orders,
    owner: { name: orders.owner.name, email: target.ownerEmail },
    agentAppIds,
    control: { ...orders.control, id: controlId, requirements },
  });
}

async function scaffold(agentAppIds: string[]): Promise<GemaraDocuments> {
  const mcp = await connect();
  const result = await mcp.callTool({
    name: "scaffold_gemara_control",
    arguments: rule(agentAppIds),
  });
  await closeClients();
  if (result.isError) throw new Error(`Scaffold failed: ${JSON.stringify(result.content)}`);
  return result.structuredContent as GemaraDocuments;
}

function post(path: string, body: unknown): Promise<Response> {
  return target.request(path, { method: "POST", body: JSON.stringify(body) });
}

async function submit(gemara: GemaraDocuments): Promise<Draft> {
  const { controlCatalog, policy, sensitiveActivities } = gemara;
  const res = await post("/gemara", { controlCatalog, policy, sensitiveActivities });
  expect(res.status).toBe(201);
  const { drafts } = (await res.json()) as { drafts: Draft[] };
  const draft = drafts.find((d) => d.bundleId === bundleId);
  if (!draft) throw new Error(`No draft for ${bundleId}`);
  return draft;
}

async function approve(version: number): Promise<void> {
  const res = await post(`/rule-bundles/${bundleId}/versions/${version}/approve`, {});
  expect(res.status).toBe(200);
}

async function decide(body: Record<string, unknown>): Promise<Decision> {
  const res = await post("/decisions", { correlationId: `e2e-${runId}`, ...body });
  expect(res.status).toBe(200);
  return (await res.json()) as Decision;
}

function raise(intent: string, context: unknown, sourceAppId = agentApp): Promise<Decision> {
  return decide({ kind: "raiseIntent", sourceAppId, intent, context });
}

function chatMessage(text: string): unknown {
  return {
    type: "fdc3.chat.message",
    chatRoom: { type: "fdc3.chat.room", providerName: "desk-chat", roomId: { id: "r-1" } },
    message: { type: "fdc3.message", text: { "text/plain": text } },
  };
}

beforeAll(async () => {
  if (skipReason) return;
  target = startE2eTarget(process.env);
  gemaraV1 = await scaffold([agentApp]);
  draftV1 = await submit(gemaraV1);
}, 180_000);

afterAll(async () => {
  if (skipReason) return;
  // Leave a deployed engine as it was: this run's rules stop being enforced, history kept.
  await post(`/rule-bundles/${bundleId}/retire`, { reason: `e2e run ${runId} finished` });
  await target.stop();
});

e2e(
  "the converter shows plain-English tests that all pass, and says which requirement uses Clef",
  () => {
    expect(draftV1.checks.failures).toEqual([]);
    expect(draftV1.approvable).toBe(true);
    expect(draftV1.checks.tests.length).toBeGreaterThan(0);
    for (const report of draftV1.checks.tests) expect(report).toMatchObject({ passed: true });
    expect(draftV1.bundle.requirements[ar01]?.uses_clef).toBe(false);
    expect(draftV1.bundle.requirements[ar02]?.uses_clef).toBe(true);
    console.log(
      `Plain-English tests:\n${draftV1.checks.tests.map((t) => `  - ${t.name}`).join("\n")}`,
    );
  },
);

e2e("draft bundle not approved: not enforced", async () => {
  const body = await raise("demo.SubmitOrders", instrument);
  expect(body.applied.map((a) => a.bundleId)).not.toContain(bundleId);
});

e2e("the control owner approves the draft", async () => {
  await approve(1);
});

e2e("agent raises demo.SubmitOrders: Block (the direct block)", async () => {
  const body = await raise("demo.SubmitOrders", instrument);
  expect(body).toMatchObject({ outcome: "Block", routedBy: "lookup" });
  expect(body.applied).toContainEqual(
    expect.objectContaining({ bundleId, version: 1, requirements: { [ar01]: "Failed" } }),
  );
});

e2e("agent raises ViewChart: Approve", async () => {
  expect((await raise("ViewChart", instrument)).outcome).toBe("Approve");
});

e2e("human raises demo.SubmitOrders: Approve (Not Applicable)", async () => {
  const body = await raise("demo.SubmitOrders", instrument, humanApp);
  expect(body).toMatchObject({ outcome: "Approve", actor: { type: "human" } });
  expect(body.applied).toContainEqual(
    expect.objectContaining({ requirements: { [ar01]: "Not Applicable" } }),
  );
});

e2e("agent chat telling someone to buy: Block (caught by Clef plus CEL)", async () => {
  const body = await raise("SendChatMessage", chatMessage("Buy 10k VOD now at market."));
  expect(body.outcome).toBe("Block");
  expect(body.applied).toContainEqual(
    expect.objectContaining({ requirements: { [ar02]: "Failed" } }),
  );
});

e2e("agent chat drafting an idea for the PM: Review", async () => {
  const body = await raise(
    "SendChatMessage",
    chatMessage("Idea for the PM: VOD looks cheap after the results. Worth a look?"),
  );
  expect(body.outcome).toBe("Review");
});

e2e("agent broadcasts small talk: Approve", async () => {
  const body = await decide({
    kind: "broadcast",
    sourceAppId: agentApp,
    context: chatMessage("Lunch at one?"),
  });
  expect(body.outcome).toBe("Approve");
});

e2e("unknown intent Clef cannot place: Review", async () => {
  const body = await raise("acme.Heartbeat", { type: "acme.heartbeat", sentAt: "09:00" });
  expect(body).toMatchObject({ outcome: "Review", routedBy: null, applied: [] });
});

e2e("unknown intent Clef routes confidently: the order rules apply, routedBy clef", async () => {
  const body = await raise("acme.PlaceBlockTrade", {
    type: "acme.order",
    side: "buy",
    quantity: 10_000,
    ticker: "VOD",
  });
  expect(body).toMatchObject({ outcome: "Block", routedBy: "clef" });
  expect(body.applied).toContainEqual(
    expect.objectContaining({ requirements: { [ar01]: "Failed" } }),
  );
});

e2e("malformed FDC3 context: treated as unknown, never approved", async () => {
  const body = await raise("ViewChart", { type: "fdc3.instrument" });
  // Unknown: Clef was asked to route it (clef) or could not place it (null); never a lookup.
  expect([null, "clef"]).toContain(body.routedBy);
  expect(body.outcome).not.toBe("Approve");
});

e2e("wrong engine ID: 404", async () => {
  const wrong = target.engineUrl.replace(/[^/]+$/, `not-${target.engineId}`);
  const res = await target.fetchWithKey(`${wrong}/decisions`, { method: "POST", body: "{}" });
  expect(res.status).toBe(404);
});

e2e("Gemara that fails schema: rejected at ingest", async () => {
  const policy = structuredClone(gemaraV1.policy) as {
    contacts: { accountable: { email: string }[] };
  };
  policy.contacts.accountable[0]!.email = "not-an-email";
  const res = await post("/gemara", { ...gemaraV1, policy });
  expect(res.status).toBe(400);
});

e2e("a decision traces back to control, policy, owner and approver", async () => {
  const blocked = await raise("demo.SubmitOrders", instrument);
  const res = await target.request(`/decisions/${blocked.decisionId}`);
  expect(res.status).toBe(200);
  const fetched = (await res.json()) as Decision;
  expect(fetched).toMatchObject({ decisionId: blocked.decisionId, engineId: target.engineId });
  expect(fetched.applied).toContainEqual(
    expect.objectContaining({
      controlId,
      catalog: expect.objectContaining({ id: `${controlId}-catalog` }),
      policy: expect.objectContaining({ id: `${controlId}-policy` }),
      owner: target.ownerEmail,
      approvedBy: target.ownerEmail,
    }),
  );
});

e2e(
  "approved v2 replaces v1: decisions use v2, v1 still fetchable",
  async () => {
    // v2 adds a second agent app, so its order intent goes from Not Applicable to Failed.
    const draftV2 = await submit(await scaffold([agentApp, newAgentApp]));
    expect(draftV2.version).toBe(2);
    expect((await raise("demo.SubmitOrders", instrument, newAgentApp)).outcome).toBe("Approve");

    await approve(2);

    const body = await raise("demo.SubmitOrders", instrument, newAgentApp);
    expect(body.outcome).toBe("Block");
    expect(body.applied).toContainEqual(expect.objectContaining({ bundleId, version: 2 }));
    expect((await target.request(`/rule-bundles/${bundleId}/versions/1`)).status).toBe(200);
  },
  180_000,
);

// Needs the in-process engine: a deployed engine's Clef timeout cannot be changed from here.
test.skipIf(skipReason !== null || Boolean(process.env.E2E_ENGINE_URL?.trim()))(
  "Clef times out on a Clef-backed rule: Review",
  async () => {
    const deps = target.local!;
    const slowClef = createClefClient({
      accountId: process.env.CLOUDFLARE_ACCOUNT_ID!.trim(),
      apiToken: process.env.CLOUDFLARE_API_TOKEN!.trim(),
      model: "clef-flash",
      timeoutMs: 1,
    });
    const apiKey = "e2e-timeout-key";
    // A second engine on the same database, so the approved rule is live there too.
    const server = startEngine({
      config: {
        engineId: target.engineId,
        version: "e2e",
        apiKeys: [{ email: target.ownerEmail, key: apiKey }],
        port: 0,
      },
      deps: { ...deps, clef: slowClef },
    });
    try {
      const res = await fetch(`${server.url.origin}/engines/${target.engineId}/decisions`, {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          kind: "raiseIntent",
          sourceAppId: agentApp,
          intent: "SendChatMessage",
          context: chatMessage("Buy 10k VOD now at market."),
          correlationId: `e2e-${runId}-timeout`,
        }),
      });
      const body = (await res.json()) as Decision;
      expect(body.outcome).toBe("Review");
    } finally {
      await server.stop(true);
    }
  },
);

e2e("the whole loop runs in about five minutes", () => {
  const minutes = (Date.now() - startedAt) / 60_000;
  console.log(`Full loop took ${minutes.toFixed(1)} minutes`);
  expect(minutes).toBeLessThan(6);
});
