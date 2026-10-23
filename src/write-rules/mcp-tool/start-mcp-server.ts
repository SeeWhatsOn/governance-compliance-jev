import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  readEngineConnection,
  registerSubmitGemaraTool,
} from "../../rule-bundles/ingest/submit-gemara-tool";
import { createGemaraMcpServer } from "./gemara-tool";

// Starts the write-rules MCP server on stdio. stdout carries the protocol, so log to stderr only.
// submit_gemara posts to the engine named by ENGINE_URL, ENGINE_ID and ENGINE_API_KEY.
// Both tools are registered here, so the scaffold tool and ingest don't import each other.
const server = createGemaraMcpServer();
registerSubmitGemaraTool(server, readEngineConnection(process.env));
await server.connect(new StdioServerTransport());
console.error("compliance-engine write-rules MCP server ready on stdio");
