import { afterEach, describe, expect, test } from "bun:test";
import catalog from "../examples/gemara/min-ctl-006-control-catalog.json" with { type: "json" };
import policy from "../examples/gemara/min-ctl-006-policy.json" with { type: "json" };
import { closeClients, connect, errorsOf, textOf } from "./mcp-test-client";

afterEach(closeClients);

describe("gemara_schema tool", () => {
  test("returns the CUE schema for the type, plus the shared definitions it uses", async () => {
    const mcp = await connect();

    const result = await mcp.callTool({ name: "gemara_schema", arguments: { type: "Policy" } });

    expect(result.isError).toBeFalsy();
    const text = textOf(result);
    expect(text).toContain("#Policy: {");
    expect(text).toContain("#Metadata: {");
    expect(text).toContain("#Contact: {");
  });

  test("works for every Gemara type, not just controls", async () => {
    const mcp = await connect();

    const result = await mcp.callTool({
      name: "gemara_schema",
      arguments: { type: "ThreatCatalog" },
    });

    expect(textOf(result)).toContain("#ThreatCatalog: {");
  });

  test("an unknown type is refused by the input schema", async () => {
    const mcp = await connect();

    const result = await mcp.callTool({ name: "gemara_schema", arguments: { type: "Memo" } });

    expect(result.isError).toBe(true);
  });
});

describe("check_gemara tool", () => {
  test("valid documents of different types pass together", async () => {
    const mcp = await connect();

    const result = await mcp.callTool({
      name: "check_gemara",
      arguments: { documents: [catalog, policy] },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ valid: true, documents: 2 });
  });

  test("a broken document comes back as its index, the path and a message to fix", async () => {
    const mcp = await connect();
    const noTitle: Record<string, unknown> = structuredClone(policy);
    delete noTitle.title;

    const result = await mcp.callTool({
      name: "check_gemara",
      arguments: { documents: [catalog, noTitle] },
    });

    expect(result.isError).toBe(true);
    expect(errorsOf(result)).toContainEqual({
      document: 1,
      path: "title",
      message: expect.any(String),
    });
  });
});
