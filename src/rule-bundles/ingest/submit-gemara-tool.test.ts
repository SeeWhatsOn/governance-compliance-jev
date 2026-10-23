import { afterEach, expect, test } from "bun:test";
import { startTestEngine, testApiKey, type TestEngine } from "../../engine/start-test-engine.ts";
import { neverPlaceOrdersRule } from "../../write-rules/examples/never-place-orders-rule.ts";
import type { GemaraDocuments } from "../../write-rules/mcp-tool/build-gemara.ts";
import { closeClients, connect, errorsOf } from "../../write-rules/mcp-tool/mcp-test-client.ts";
import { registerSubmitGemaraTool, type EngineConnection } from "./submit-gemara-tool.ts";
import type { BundleSummary } from "../store/rule-store.ts";

let engine: TestEngine | undefined;

afterEach(async () => {
  await closeClients();
  await engine?.stop();
  engine = undefined;
});

async function startWithMcp() {
  engine = await startTestEngine({ engineId: "desk-1" });
  const connection: EngineConnection = {
    url: engine.baseUrl,
    engineId: "desk-1",
    apiKey: testApiKey,
  };
  const mcp = await connect((server) => registerSubmitGemaraTool(server, connection));
  return { e: engine, mcp };
}

async function listBundles(e: TestEngine): Promise<BundleSummary[]> {
  const body = (await (await e.request("/engines/desk-1/rule-bundles")).json()) as {
    bundles: BundleSummary[];
  };
  return body.bundles;
}

test("scaffold output submitted through MCP becomes a draft bundle", async () => {
  const { e, mcp } = await startWithMcp();
  const scaffold = await mcp.callTool({
    name: "scaffold_gemara_control",
    arguments: neverPlaceOrdersRule(),
  });

  // Passed straight through, gemaraVersion and all.
  const result = await mcp.callTool({
    name: "submit_gemara",
    arguments: scaffold.structuredContent as GemaraDocuments,
  });

  expect(result.isError).toBeFalsy();
  expect(result.structuredContent).toMatchObject({
    drafts: [
      {
        bundleId: "apa-ctl-006-execute-prohibit-rule",
        version: 1,
        status: "draft",
        bundle: { tests: [{}] },
      },
    ],
  });
  expect(await listBundles(e)).toHaveLength(1);
});

test("invalid Gemara comes back as tool errors and stores nothing", async () => {
  const { e, mcp } = await startWithMcp();
  const scaffold = await mcp.callTool({
    name: "scaffold_gemara_control",
    arguments: neverPlaceOrdersRule(),
  });
  const { policy, sensitiveActivities } = scaffold.structuredContent as GemaraDocuments;

  const result = await mcp.callTool({
    name: "submit_gemara",
    arguments: { controlCatalog: { metadata: { type: "Nonsense" } }, policy, sensitiveActivities },
  });

  expect(result.isError).toBe(true);
  expect(errorsOf(result)).toEqual([
    { document: "controlCatalog", path: "metadata.type", message: expect.any(String) },
  ]);
  expect(await listBundles(e)).toEqual([]);
});

test("without an engine configured, the tool says how to set one", async () => {
  const mcp = await connect((server) => registerSubmitGemaraTool(server, undefined));
  const result = await mcp.callTool({
    name: "submit_gemara",
    arguments: { controlCatalog: {}, policy: {}, sensitiveActivities: {} },
  });

  expect(result.isError).toBe(true);
  expect(JSON.stringify(result.content)).toContain("ENGINE_URL");
});
