import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import packageJson from "../../../package.json" with { type: "json" };
import { checkGemaraDocuments, GEMARA_TYPES, GEMARA_VERSION } from "../check-gemara/check-gemara";
import { readGemaraSchema } from "./gemara-schema";

/**
 * Build the write-rules MCP server with `gemara_schema` and `check_gemara`, the two tools the Gemara
 * skill uses to write any Gemara document. Kept apart from the transport so tests run it in-process.
 * `start-mcp-server.ts` adds `convert_gemara`, so this module doesn't depend on the Jev conversion.
 */
export function createGemaraMcpServer(): McpServer {
  const server = new McpServer({
    name: "governance-compliance-jev-gemara",
    version: packageJson.version,
  });

  server.registerTool(
    "gemara_schema",
    {
      title: "Gemara schema",
      description:
        `The Gemara v${GEMARA_VERSION} CUE schema for one document type, with the shared definitions it uses. ` +
        "Fields without `?` are required. Read it before drafting a document of that type.",
      inputSchema: { type: z.enum(GEMARA_TYPES) },
    },
    async ({ type }): Promise<CallToolResult> => ({
      content: [{ type: "text", text: await readGemaraSchema(type) }],
    }),
  );

  server.registerTool(
    "check_gemara",
    {
      title: "Check Gemara",
      description:
        `Check one or more Gemara JSON documents against the v${GEMARA_VERSION} CUE schemas. Every document must set ` +
        "`metadata.type` and `metadata.gemara-version`. On failure returns isError with {document, path, message}[], " +
        "where document is the index in the list, so you can fix the field and check again.",
      inputSchema: { documents: z.array(z.record(z.string(), z.unknown())).min(1) },
    },
    async ({ documents }): Promise<CallToolResult> => {
      const errors = await checkGemaraDocuments(documents);
      if (errors.length > 0)
        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ errors }, null, 2) }],
        };
      const valid = { valid: true, documents: documents.length };
      return { content: [{ type: "text", text: JSON.stringify(valid) }], structuredContent: valid };
    },
  );
  return server;
}
