import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readEngineConnection, registerSubmitGemaraTool } from "../../rule-sets/submit-gemara-tool";
import { createGemaraMcpServer } from "./gemara-tool";

// Starts the write-rules MCP server on stdio. stdout carries the protocol, so log to stderr only.
// submit_gemara posts to the engine named by ENGINE_URL, ENGINE_ID and ENGINE_API_KEY.
// submit_gemara is registered here, so the Gemara tools and the engine don't import each other.
const server = createGemaraMcpServer();
registerSubmitGemaraTool(server, readEngineConnection(process.env));
await server.connect(new StdioServerTransport());
console.error("Gemara MCP server ready on stdio");
