import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { checkGemaraDocument } from "../check-gemara/check-gemara";
import { buildGemara, structuredControlShape, type StructuredControl } from "./build-gemara";

/** Which document a tool error is in: the rule as handed over, or one of the scaffolded Gemara documents. */
export type ToolErrorDocument = "controlCatalog" | "policy" | "sensitiveActivities";

/** One problem the tool reports, shaped so an LLM can fix the field and retry. */
export type ToolError = { document: ToolErrorDocument; path: string; message: string };

/** Build the write-rules MCP server. Kept apart from the transport so tests run it in-process. */
export function createGemaraMcpServer(): McpServer {
  const server = new McpServer({ name: "compliance-engine-write-rules", version: "0.1.0" });

  server.registerTool(
    "scaffold_gemara_control",
    {
      title: "Scaffold Gemara control",
      description:
        "Turn one structured rule (sensitive activity, owner, agent app ids, control, policy values, guidance) into Gemara " +
        "v1.6.0 control catalog, policy and sensitive activity JSON, checked against the Gemara CUE schemas. " +
        "Set a requirement's mode to Manual when a person, not a rule, has to check it. " +
        "On failure returns isError with {document, path, message}[] so you can fix the input and retry.",
      inputSchema: structuredControlShape,
    },
    scaffoldGemaraControl,
  );

  return server;
}

async function scaffoldGemaraControl(input: StructuredControl): Promise<CallToolResult> {
  const output = buildGemara(input);
  const documents = {
    controlCatalog: output.controlCatalog,
    policy: output.policy,
    sensitiveActivities: output.sensitiveActivities,
  } satisfies Record<ToolErrorDocument, unknown>;
  const errors = (
    await Promise.all(
      (Object.keys(documents) as (keyof typeof documents)[]).map(async (document) =>
        (await checkGemaraDocument(documents[document])).map((error): ToolError => ({ document, ...error })),
      ),
    )
  ).flat();
  if (errors.length > 0) return toolErrorResult(errors);
  return {
    content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
    structuredContent: output,
  };
}

function toolErrorResult(errors: ToolError[]): CallToolResult {
  return { isError: true, content: [{ type: "text", text: JSON.stringify({ errors }, null, 2) }] };
}
