import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolError } from "../check-gemara/check-gemara";
import { createGemaraMcpServer } from "./gemara-tool";

// Test-only helpers for calling the Gemara MCP server in-process.

/** What `client.callTool` resolves to. */
export type CallResult = Awaited<ReturnType<Client["callTool"]>>;

const openClients: Client[] = [];

/**
 * Connect an MCP client to a fresh in-process Gemara MCP server. `addTools` registers extra tools
 * (e.g. `submit_gemara`) the way `start-mcp-server.ts` does. Close it with `closeClients`.
 */
export async function connect(addTools: (server: McpServer) => void = () => {}): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createGemaraMcpServer();
  addTools(server);
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientTransport);
  openClients.push(client);
  return client;
}

/** Close every client opened by `connect`; call it from `afterEach`. */
export async function closeClients(): Promise<void> {
  await Promise.all(openClients.splice(0).map((client) => client.close()));
}

/** The text parts of a tool result, joined. */
export function textOf(result: CallResult): string {
  const content = Array.isArray(result.content) ? result.content : [];
  return content.map((part: { type: string; text?: string }) => part.text ?? "").join("\n");
}

/** The errors in a failed scaffold or submit tool result. */
export function errorsOf(result: CallResult): ToolError[] {
  return (JSON.parse(textOf(result)) as { errors: ToolError[] }).errors;
}
