import { afterEach, describe, expect, test } from "bun:test";
import { neverPlaceOrdersRule } from "../examples/never-place-orders-rule";
import { closeClients, connect, errorsOf, textOf } from "../mcp-tool/mcp-test-client";
import { checkGemaraDocument } from "../check-gemara/check-gemara";
import type { GemaraDocuments } from "../mcp-tool/build-gemara";
import { registerSubmitGemaraTool } from "../../rule-bundles/ingest/submit-gemara-tool";

// Scripted runs of the tool calls the Ten Factor skill makes. The chat itself is not tested.

const SKILL_FILE = `${import.meta.dir}/SKILL.md`;

afterEach(closeClients);

describe("Ten Factor skill", () => {
  test("every MCP tool the skill names is served by the Gemara MCP server", async () => {
    const skill = await Bun.file(SKILL_FILE).text();
    const named = [...skill.matchAll(/mcp__gemara__([a-z_]+)/g)].map((match) => match[1] ?? "");
    // Both tools, as start-mcp-server.ts registers them.
    const mcp = await connect((server) => registerSubmitGemaraTool(server, undefined));
    const served = (await mcp.listTools()).tools.map((tool) => tool.name);

    expect(named.length).toBeGreaterThan(0);
    for (const name of named) expect(served).toContain(name);
  });

  test('"Our AI assistant must never place orders" ends as Gemara that passes the schemas', async () => {
    const mcp = await connect();

    // First draft straight from the sentence: no owner or guidance yet, so the tool names what to ask for.
    const sentence = neverPlaceOrdersRule();
    const firstDraft = { sensitiveActivity: sentence.sensitiveActivity, control: sentence.control };
    const first = await mcp.callTool({ name: "scaffold_gemara_control", arguments: firstDraft });
    expect(first.isError).toBe(true);
    expect(textOf(first)).toContain("owner");
    expect(textOf(first)).toContain("guidance");
    expect(textOf(first)).toContain("agentAppIds");

    // After the clarifying questions are answered.
    const result = await mcp.callTool({
      name: "scaffold_gemara_control",
      arguments: neverPlaceOrdersRule(),
    });
    expect(result.isError).toBeFalsy();
    const output = result.structuredContent as GemaraDocuments;
    for (const doc of [output.controlCatalog, output.policy, output.sensitiveActivities]) {
      expect(await checkGemaraDocument(doc)).toEqual([]);
    }
    expect(output.controlCatalog).toMatchObject({
      controls: [{ "assessment-requirements": [{ applicability: ["demo.SubmitOrders"] }] }],
    });
  });

  test("a sound rule that uses a judgement-sounding word is not rejected by the tool", async () => {
    const mcp = await connect();
    const rule = neverPlaceOrdersRule();
    rule.control.requirements[0]!.text =
      "The AI Portfolio Assistant MUST NOT raise any intent in the blocked-intents list, however significant the order.";
    const result = await mcp.callTool({ name: "scaffold_gemara_control", arguments: rule });

    expect(result.isError).toBeFalsy();
  });

  test("a requirement the owner marks Manual scaffolds Gemara that passes the schemas", async () => {
    const mcp = await connect();
    const rule = neverPlaceOrdersRule();
    const requirement = {
      ...rule.control.requirements[0]!,
      text: "The assistant should handle orders appropriately.",
    };
    const manual = {
      ...rule,
      control: { ...rule.control, requirements: [{ ...requirement, mode: "Manual" }] },
    };
    const result = await mcp.callTool({ name: "scaffold_gemara_control", arguments: manual });

    expect(result.isError).toBeFalsy();
    const output = result.structuredContent as GemaraDocuments;
    for (const doc of [output.controlCatalog, output.policy, output.sensitiveActivities]) {
      expect(await checkGemaraDocument(doc)).toEqual([]);
    }
    expect(output.policy).toMatchObject({
      adherence: { "assessment-plans": [{ "evaluation-methods": [{ mode: "Manual" }] }] },
    });
  });

  test("invalid input comes back as errors with a path and a message", async () => {
    const mcp = await connect();
    const rule = neverPlaceOrdersRule();
    rule.owner.email = "not-an-email";
    const result = await mcp.callTool({ name: "scaffold_gemara_control", arguments: rule });

    expect(result.isError).toBe(true);
    expect(errorsOf(result)).toContainEqual({
      document: "policy",
      path: "contacts.accountable.0.email",
      message: expect.any(String),
    });
  });
});
