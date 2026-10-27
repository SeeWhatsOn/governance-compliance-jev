import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerConvertGemaraTool } from "../../rule-sets/convert-gemara-tool";
import { createGemaraMcpServer } from "./gemara-tool";

// Starts the write-rules MCP server on stdio. stdout carries the protocol, so log to stderr only.
// convert_gemara is registered here, so the Gemara tools and the Jev conversion don't import each other.
const server = createGemaraMcpServer();
registerConvertGemaraTool(server);
await server.connect(new StdioServerTransport());
console.error("Gemara MCP server ready on stdio");
