import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

/** Where the MCP tool finds the engine. Read from `ENGINE_URL`, `ENGINE_ID` and `ENGINE_API_KEY`. */
export type EngineConnection = { url: string; engineId: string; apiKey: string };

/** The engine connection from env, or undefined when any part is missing. */
export function readEngineConnection(
  env: Record<string, string | undefined>,
): EngineConnection | undefined {
  const url = env.ENGINE_URL?.trim();
  const engineId = env.ENGINE_ID?.trim();
  const apiKey = env.ENGINE_API_KEY?.trim();
  return url && engineId && apiKey ? { url, engineId, apiKey } : undefined;
}

// Same documents list `check_gemara` takes, so checked Gemara passes straight through.
const submitGemaraShape = {
  name: z.string().optional(),
  documents: z.array(z.record(z.string(), z.unknown())).min(1),
};

type SubmitGemaraInput = z.infer<z.ZodObject<typeof submitGemaraShape>>;

function errorResult(body: unknown): CallToolResult {
  return { isError: true, content: [{ type: "text", text: JSON.stringify(body, null, 2) }] };
}

/**
 * Registers `submit_gemara`. It POSTs to the engine's `/rule-sets` route rather than converting
 * in-process: the MCP server is a separate stdio process, and going over HTTP keeps one process
 * owning the SQLite store, with the API key checked as usual.
 */
export function registerSubmitGemaraTool(
  server: McpServer,
  engine: EngineConnection | undefined,
): void {
  server.registerTool(
    "submit_gemara",
    {
      title: "Submit Gemara to the engine",
      description:
        "Upload Gemara documents (at least one ControlCatalog, optionally a Policy with its values) to the engine. " +
        "The engine checks them, converts each assessment requirement to a Jev rule and saves the rules as a rule " +
        "set. Returns the rule set UUID the middleware uses, with its rules, or isError with the problems to fix.",
      inputSchema: submitGemaraShape,
    },
    (input: SubmitGemaraInput) => submitGemara(engine, input),
  );
}

async function submitGemara(
  engine: EngineConnection | undefined,
  input: SubmitGemaraInput,
): Promise<CallToolResult> {
  if (!engine) {
    return errorResult({
      error:
        "No engine configured. Set ENGINE_URL, ENGINE_ID and ENGINE_API_KEY for the MCP server.",
    });
  }
  let res: Response;
  try {
    res = await fetch(
      `${engine.url.replace(/\/$/, "")}/engines/${encodeURIComponent(engine.engineId)}/rule-sets`,
      {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${engine.apiKey}` },
        body: JSON.stringify(input),
      },
    );
  } catch (error) {
    return errorResult({
      error: `Engine unreachable at ${engine.url}: ${error instanceof Error ? error.message : error}`,
    });
  }
  const body: unknown = await res
    .json()
    .catch(() => ({ error: `Engine answered ${res.status} with no JSON` }));
  if (!res.ok || typeof body !== "object" || body === null) return errorResult(body);
  return {
    content: [{ type: "text", text: JSON.stringify(body, null, 2) }],
    structuredContent: { ...body },
  };
}
