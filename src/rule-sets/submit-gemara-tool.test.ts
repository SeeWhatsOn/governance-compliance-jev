import { afterEach, expect, test } from "bun:test";
import catalog from "../write-rules/examples/gemara/min-ctl-006-control-catalog.json" with { type: "json" };
import policy from "../write-rules/examples/gemara/min-ctl-006-policy.json" with { type: "json" };
import { closeClients, connect, textOf } from "../write-rules/mcp-tool/mcp-test-client";
import { startTestEngine, testApiKey, type TestEngine } from "../engine/start-test-engine.ts";
import { registerSubmitGemaraTool } from "./submit-gemara-tool.ts";

let engine: TestEngine | undefined;

afterEach(async () => {
  await closeClients();
  await engine?.stop();
  engine = undefined;
});

async function submitClient() {
  engine = await startTestEngine();
  const connection = { url: engine.baseUrl, engineId: "test-engine", apiKey: testApiKey };
  return connect((server) => registerSubmitGemaraTool(server, connection));
}

test("submit_gemara uploads the documents and returns the rule set UUID", async () => {
  const mcp = await submitClient();

  const result = await mcp.callTool({
    name: "submit_gemara",
    arguments: { name: "Demo", documents: [catalog, policy] },
  });

  expect(result.isError).toBeFalsy();
  const { ruleSetId } = result.structuredContent as { ruleSetId: string };
  expect(engine!.deps.ruleSets.get(ruleSetId)?.name).toBe("Demo");
});

test("submit_gemara passes the engine's errors back so the skill can fix them", async () => {
  const mcp = await submitClient();

  const result = await mcp.callTool({ name: "submit_gemara", arguments: { documents: [policy] } });

  expect(result.isError).toBe(true);
  expect(textOf(result)).toContain("Send at least one ControlCatalog");
});

test("with no engine configured, submit_gemara says which settings are missing", async () => {
  const mcp = await connect((server) => registerSubmitGemaraTool(server, undefined));

  const result = await mcp.callTool({ name: "submit_gemara", arguments: { documents: [catalog] } });

  expect(result.isError).toBe(true);
  expect(textOf(result)).toContain("ENGINE_URL");
});
