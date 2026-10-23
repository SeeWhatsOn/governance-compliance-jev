# write-rules

Turns a plain-English rule ("Our AI assistant must never place orders") into valid Gemara. Install and usage: [main README](../../README.md#write-rules-with-claude).

```mermaid
flowchart LR
    Skill["skill/<br/>Claude asks the owner questions"] --> Tool["mcp-tool/<br/>turns the answers into Gemara"] --> Check["check-gemara/<br/>runs cue vet on the result"]
```

| Folder          | Job                                                                                                                                                                | Start with                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| `skill/`        | The guide Claude follows in chat (linked from `.claude/skills/ten-factor-rule`)                                                                                    | `SKILL.md`                               |
| `mcp-tool/`     | The `scaffold_gemara_control` MCP tool: builds the control catalog, policy and sensitive activities. Also serves `submit_gemara` (from `src/rule-bundles/ingest/`) | `gemara-tool.ts`, then `build-gemara.ts` |
| `check-gemara/` | Checks any Gemara document against the v1.6.0 schemas and returns `{path, message}` errors                                                                         | `check-gemara.ts`                        |
| `examples/`     | Sample Gemara and the "never place orders" rule, used by the tests                                                                                                 | `never-place-orders-rule.ts`             |
