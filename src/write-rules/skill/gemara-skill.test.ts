import { afterEach, expect, test } from "bun:test";
import { closeClients, connect } from "../mcp-tool/mcp-test-client";
import { registerSubmitGemaraTool } from "../../rule-sets/submit-gemara-tool";

// The chat itself is not tested; this keeps the skill and the MCP server in step.

const SKILL_FILE = `${import.meta.dir}/SKILL.md`;

afterEach(closeClients);

test("every MCP tool the Gemara skill names is served by the Gemara MCP server", async () => {
  const skill = await Bun.file(SKILL_FILE).text();
  const named = [...skill.matchAll(/mcp__gemara__([a-z_]+)/g)].map((match) => match[1] ?? "");
  // All three tools, as start-mcp-server.ts registers them.
  const mcp = await connect((server) => registerSubmitGemaraTool(server, undefined));
  const served = (await mcp.listTools()).tools.map((tool) => tool.name);

  expect(named.length).toBeGreaterThan(0);
  for (const name of named) expect(served).toContain(name);
});
