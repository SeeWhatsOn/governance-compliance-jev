import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createGemaraMcpServer } from "./gemara-tool";

// Starts the write-rules MCP server on stdio. stdout carries the protocol, so log to stderr only.
await createGemaraMcpServer().connect(new StdioServerTransport());
console.error("compliance-engine write-rules MCP server ready on stdio");
