# write-rules

Step 1: the MCP server behind the `ten-factor` plugin's `governance` skill. It checks Gemara of any type and converts it to a rules file. Usage: [main README](../../README.md#use-the-skill).

```mermaid
flowchart LR
    Skill["plugin/skills/governance/<br/>the Ten Factor interview"] --> Schema["mcp-tool/ gemara_schema<br/>what the type needs"]
    Skill --> Check["mcp-tool/ check_gemara<br/>runs cue vet"]
    Check --> Convert["mcp-tool/ convert_gemara<br/>rules file to paste into Sail"]
    Build["mcp-tool/ build-plugin-server.ts"] -->|bun run build:plugin| Bundle["plugin/server/mcp-server.js<br/>runs on Node"]
```

| Folder          | Job                                                                                                  | Start with        |
| --------------- | ---------------------------------------------------------------------------------------------------- | ----------------- |
| `mcp-tool/`     | `gemara_schema`, `check_gemara`, `convert_gemara` (uses `src/rules/`), and the plugin server build   | `gemara-tool.ts`  |
| `check-gemara/` | Checks any Gemara document against the v1.6.0 schemas in `plugin/schemas/gemara/`; `{path, message}` | `check-gemara.ts` |
| `examples/`     | Sample Gemara used by the tests                                                                      | `gemara/`         |

`plugin.test.ts` keeps the plugin in step: the committed bundle matches the source, the manifests point at it, and every tool the skill may call is served when it runs on Node.

This server ships to users on Node, so its code path uses Node built-ins (`node:child_process`, `node:fs`) rather than Bun's.
