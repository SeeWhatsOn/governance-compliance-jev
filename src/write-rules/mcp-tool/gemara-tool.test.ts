import { afterEach, describe, expect, test } from "bun:test";
import { neverPlaceOrdersRule } from "../examples/never-place-orders-rule";
import { closeClients, connect, errorsOf, textOf } from "./mcp-test-client";
import { checkGemaraDocument } from "../check-gemara/check-gemara";
import type { GemaraDocuments } from "./build-gemara";

afterEach(closeClients);

describe("scaffold_gemara_control tool", () => {
  test("turns a structured rule into control, policy and sensitive activity that pass the Gemara schemas", async () => {
    const mcp = await connect();
    const result = await mcp.callTool({
      name: "scaffold_gemara_control",
      arguments: neverPlaceOrdersRule(),
    });

    expect(result.isError).toBeFalsy();
    const output = result.structuredContent as GemaraDocuments;
    expect(output.gemaraVersion).toBe("1.6.0");
    for (const doc of [output.controlCatalog, output.policy, output.sensitiveActivities]) {
      expect(await checkGemaraDocument(doc)).toEqual([]);
    }
  });

  test("the control keeps its stable id, names its owner and links its guidance", async () => {
    const mcp = await connect();
    const result = await mcp.callTool({
      name: "scaffold_gemara_control",
      arguments: neverPlaceOrdersRule(),
    });
    const { controlCatalog, policy } = result.structuredContent as GemaraDocuments;

    expect(controlCatalog).toMatchObject({
      metadata: {
        author: { name: "Chief Investment Officer" },
        "mapping-references": [
          { id: "FINOS-AIR", url: "https://air-governance-framework.finos.org/" },
        ],
      },
      controls: [
        {
          id: "apa-ctl-006-execute-prohibit",
          "assessment-requirements": [{ id: "apa-ctl-006-execute-prohibit.ar01" }],
          guidelines: [
            { "reference-id": "FINOS-AIR", entries: [{ "reference-id": "AIR-PREV-018" }] },
          ],
        },
      ],
    });
    expect(policy).toMatchObject({
      contacts: { accountable: [{ name: "Chief Investment Officer", email: "cio@example.com" }] },
    });
  });

  test("thresholds and lists go in the policy, not the control", async () => {
    const mcp = await connect();
    const result = await mcp.callTool({
      name: "scaffold_gemara_control",
      arguments: neverPlaceOrdersRule(),
    });
    const { controlCatalog, policy } = result.structuredContent as GemaraDocuments;

    expect(policy).toMatchObject({
      adherence: {
        "assessment-plans": [
          {
            "requirement-id": "apa-ctl-006-execute-prohibit.ar01",
            parameters: [{ id: "blocked-intents", "accepted-values": ["demo.SubmitOrders"] }],
          },
        ],
      },
    });
    // The requirement names the list; only the policy holds its values, so they change without a new rule.
    expect(controlCatalog).toMatchObject({
      controls: [
        { "assessment-requirements": [{ text: expect.stringContaining("blocked-intents list") }] },
      ],
    });
    expect(JSON.stringify(controlCatalog)).not.toContain('"accepted-values"');
  });

  test("the agent app ids the rule applies to are recorded in the policy scope", async () => {
    const mcp = await connect();
    const rule = {
      ...neverPlaceOrdersRule(),
      agentAppIds: ["ai-portfolio-assistant", "research-copilot"],
    };
    const result = await mcp.callTool({ name: "scaffold_gemara_control", arguments: rule });
    const { policy } = result.structuredContent as GemaraDocuments;

    expect(policy.scope).toEqual({
      in: { technologies: ["ai-portfolio-assistant", "research-copilot"] },
    });
  });

  test("a rule that names no agent app is rejected", async () => {
    const mcp = await connect();
    const result = await mcp.callTool({
      name: "scaffold_gemara_control",
      arguments: { ...neverPlaceOrdersRule(), agentAppIds: [] },
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("agentAppIds");
  });

  test("the sensitive activity is recorded and every document declares Gemara 1.6.0", async () => {
    const mcp = await connect();
    const result = await mcp.callTool({
      name: "scaffold_gemara_control",
      arguments: neverPlaceOrdersRule(),
    });
    const output = result.structuredContent as GemaraDocuments;

    expect(output.sensitiveActivities).toMatchObject({
      metadata: { type: "CapabilityCatalog" },
      capabilities: [{ id: "demo.SubmitOrders", title: "Submit Orders" }],
    });
    for (const doc of [output.controlCatalog, output.policy, output.sensitiveActivities]) {
      expect(doc).toMatchObject({ metadata: { "gemara-version": "1.6.0" } });
    }
  });

  test("a requirement can apply to its own activity, recorded as an intent or a context type", async () => {
    const mcp = await connect();
    const orders = neverPlaceOrdersRule();
    const chat = {
      text: "The AI Portfolio Assistant MUST NOT tell anyone to place a trade in a chat message.",
      appliesTo: {
        id: "fdc3.chat.message",
        kind: "contextType",
        title: "Chat message",
        description: "A chat message sent or broadcast over FDC3.",
      },
    };
    const requirements = [...orders.control.requirements, chat];
    const rule = { ...orders, control: { ...orders.control, requirements } };
    const result = await mcp.callTool({ name: "scaffold_gemara_control", arguments: rule });

    expect(result.isError).toBeFalsy();
    const output = result.structuredContent as GemaraDocuments;
    expect(output.controlCatalog).toMatchObject({
      metadata: {
        "applicability-groups": [{ id: "demo.SubmitOrders" }, { id: "fdc3.chat.message" }],
      },
      controls: [
        {
          "assessment-requirements": [
            { applicability: ["demo.SubmitOrders"] },
            { applicability: ["fdc3.chat.message"] },
          ],
        },
      ],
    });
    // The capability's group says which kind of FDC3 activity it is, so the engine need not guess.
    expect(output.sensitiveActivities).toMatchObject({
      capabilities: [
        { id: "demo.SubmitOrders", group: "fdc3-intents" },
        { id: "fdc3.chat.message", group: "fdc3-context-types" },
      ],
    });
    for (const doc of [output.controlCatalog, output.policy, output.sensitiveActivities]) {
      expect(await checkGemaraDocument(doc)).toEqual([]);
    }
  });

  test("input that breaks a Gemara schema comes back as document + path + message", async () => {
    const mcp = await connect();
    const rule = neverPlaceOrdersRule();
    rule.owner.email = "not-an-email";
    const result = await mcp.callTool({ name: "scaffold_gemara_control", arguments: rule });

    expect(result.isError).toBe(true);
    expect(errorsOf(result)).toContainEqual(
      expect.objectContaining({ document: "policy", path: "contacts.accountable.0.email" }),
    );
  });

  test("a rule without an owner or with an unstable control id is rejected", async () => {
    const mcp = await connect();
    const rule = { ...neverPlaceOrdersRule(), owner: { name: " " } };
    rule.control.id = "APA Control 6";
    const result = await mcp.callTool({ name: "scaffold_gemara_control", arguments: rule });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("owner.name");
    expect(textOf(result)).toContain("control.id");
  });
});
