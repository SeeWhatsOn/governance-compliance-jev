# write-rules

Step 1: turns governance described in plain English into checked Gemara of any type. Usage: [main README](../../README.md#quick-start).

```mermaid
flowchart LR
    Skill["skill/<br/>Claude asks for every required field"] --> Schema["mcp-tool/ gemara_schema<br/>what the type needs"]
    Skill --> Check["mcp-tool/ check_gemara<br/>runs cue vet"]
    Check --> Convert["convert_gemara<br/>(src/rule-sets/) rules file to paste into Sail"]
```

| Folder          | Job                                                                                                 | Start with        |
| --------------- | --------------------------------------------------------------------------------------------------- | ----------------- |
| `skill/`        | The guide Claude follows in chat (linked from `.claude/skills/gemara`)                              | `SKILL.md`        |
| `mcp-tool/`     | `gemara_schema` and `check_gemara`. The server also serves `convert_gemara` (from `src/rule-sets/`) | `gemara-tool.ts`  |
| `check-gemara/` | Checks any Gemara document against the v1.6.0 schemas and returns `{path, message}` errors          | `check-gemara.ts` |
| `examples/`     | Sample Gemara used by the tests                                                                     | `gemara/`         |
