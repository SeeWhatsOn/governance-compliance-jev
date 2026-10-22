# compliance-engine

A governance engine for AI agents on the trading desktop. Control owners write rules in plain English; the engine checks every agent action (an FDC3 activity) against those rules and answers **Approve**, **Review** or **Block**, with an audit trail for every decision.

> **Status:** early build. See the [milestones](https://github.com/SeeWhatsOn/compliance-engine/milestones) for progress and the [spec](docs/spec.md) for the full design.

## How it works

The engine has two stages. In the **build stage**, a person turns a rule into an approved, tested rule bundle; nothing goes live without approval. In the **run stage**, every agent call is checked against the live bundles.

```mermaid
flowchart LR
    subgraph Build["Build stage: rule in, approved bundle out"]
        direction TB
        Owner([Control owner]) -->|plain English| Skill[Ten Factor skill<br/>asks clarifying questions]
        Skill -->|structured control| Tool[Gemara MCP tool<br/>scaffolds + validates]
        Tool -->|Gemara JSON| Ingest[Ingest<br/>POST /gemara]
        Ingest --> Conv[Converter<br/>LLM drafts CEL, Clef questions, tests]
        Conv -->|compile + run tests| Draft[Draft rule bundle]
        Draft -->|person approves| Store[(Rule store<br/>SQLite, versioned)]
    end

    subgraph Run["Run stage: every agent call"]
        direction TB
        Sail([Desktop agent / Sail]) -->|FDC3 activity| Router{Router<br/>known intent?}
        Router -->|yes| Match[Matching live bundles]
        Router -->|no| ClefR[Clef: which category?]
        ClefR -->|confident| Match
        ClefR -->|unsure| Review1[Review]
        Match -->|bundle needs Clef?| ClefQ[Clef: score free text]
        Match --> CEL[CEL decides]
        ClefQ -->|scores as facts| CEL
        CEL --> Worst[Worst result wins]
        Worst --> Out[Approve / Review / Block]
        Out --> Log[(Evidence store<br/>Gemara evaluation log)]
        Out -->|response| Sail
    end

    Store -->|live bundles| Match
```

### Data flow, step by step

| Step | Data in | Data out | Where it lives |
|---|---|---|---|
| 1. Describe a rule | Plain English | Structured control (activity, owner, policy) | Chat with the Ten Factor skill |
| 2. Scaffold | Structured control | Gemara control, policy, sensitive activity | Gemara MCP tool |
| 3. Ingest | Gemara JSON | Validated Gemara | `POST /engines/{id}/gemara` |
| 4. Convert | Validated Gemara | Draft bundle: CEL, Clef questions, tests | Converter |
| 5. Approve | Draft bundle | Live, versioned bundle + approver record | Rule store |
| 6. Decide | FDC3 activity | Approve / Review / Block | `POST /engines/{id}/decisions` |
| 7. Record | Decision | Gemara evaluation log | Evidence store |
| 8. Trace | Decision ID | Control, policy, owner, approver | `GET /engines/{id}/decisions/{id}` |

### What each part does

| Part | Stage | Job |
|---|---|---|
| Ten Factor skill | Build | Guides the LLM through Ten Factor Governance so the rule names its activity, owner and policy |
| Gemara MCP tool | Build | Turns structured input into Gemara and checks it against the Gemara CUE schemas |
| Ingest | Build | Accepts Gemara JSON over REST and rejects anything invalid |
| Converter | Build | LLM drafts CEL and tests; a draft can't be approved until it compiles and its tests pass |
| Rule store | Both | Append-only, versioned rule bundles with who approved them and when |
| Router | Run | Matches an activity to bundles by lookup; asks Clef only for unknowns |
| Clef adapter | Run | One place for all Clef (AI classifier) calls; Clef down means Review |
| CEL evaluator | Both | Runs each rule. **CEL always makes the final call**, never the AI |
| Aggregator | Run | Combines results: Block beats Review beats Approve |
| Evidence store | Run | One Gemara evaluation log per decision, append-only |

### Where AI is used (and where it isn't)

| | AI involved? |
|---|---|
| Drafting Gemara and CEL | Yes, the LLM drafts; a person approves |
| Reading free text in a message | Yes, Clef gives scores |
| Routing unknown activities | Yes, Clef picks a category (never approves on its own) |
| The final decision | **No**, CEL always decides |

## Related: AI Portfolio Assistant artifacts

The governance artifacts this engine enforces (Gemara controls, policy, risks, ISO 42001 docs, architecture and demo steps) live in **[ten-factor-governance → ai-portfolio-assistant](https://github.com/risk-first/ten-factor-governance/tree/main/docs/artifacts/finos/ai-portfolio-assistant)**. Use them as the source of rules and test fixtures.

## Stack

| Layer | Choice |
|---|---|
| Runtime, server, tests | [Bun](https://bun.com) (`Bun.serve`, `bun test`) |
| Language | Strict TypeScript |
| Storage | SQLite via `bun:sqlite` |
| Rule language | [CEL](https://cel.dev) via `@bufbuild/cel` |
| Governance format | Gemara v1.6.0, validated with the official `cue` CLI |
| Activity format | [FDC3](https://fdc3.finos.org) |
| AI classifier | Clef (behind an adapter, faked in tests) |

## Quick start

```bash
brew install cue   # Gemara schema validation
bun install
bun run mcp        # start the Gemara MCP tool (stdio)
bun test           # unit + integration tests
bun check          # type check
```

The engine server (`index.ts`) is not built yet; it lands in milestone 3.

## Write rules with Claude

Turn a plain-English rule into valid Gemara by chatting with Claude. Nothing is enforced yet; the output is a draft for ingest (milestone 2).

### How it works

```mermaid
sequenceDiagram
    actor Owner as Control owner
    participant Skill as Claude + Ten Factor skill
    participant Tool as Gemara MCP tool
    participant Cue as cue vet (Gemara v1.6.0)
    Owner->>Skill: "Our AI assistant must never place orders"
    Skill->>Owner: Questions about gaps (activity, owner, agent app ids, guidance)
    Owner->>Skill: Answers; tighten or mark Manual for vague parts
    Skill->>Tool: scaffold_gemara_control(structured rule)
    Tool->>Cue: Check control catalog, policy, sensitive activities
    alt Schema errors
        Cue-->>Tool: path + message
        Tool-->>Skill: errors
        Skill->>Tool: Fixed rule, retry
    else Valid
        Tool-->>Skill: Three Gemara JSON documents
        Skill->>Owner: Summary table + Gemara JSON
    end
```

### Install

| Need | Install | Check |
|---|---|---|
| [Bun](https://bun.com) | `curl -fsSL https://bun.sh/install \| bash` | `bun --version` |
| [CUE](https://cuelang.org) CLI | `brew install cue` | `cue version` |
| Packages | `bun install` (in this repo) | `bun test` passes |
| [Claude Code](https://claude.com/claude-code) | See its docs | `claude --version` |

The Gemara schemas are already in `schemas/gemara/`, so no network is needed to validate.

### Use it in Claude Code

1. Open Claude Code in this repo: `cd compliance-engine && claude`.
2. Approve the `gemara` MCP server when asked (it comes from `.mcp.json`). Check it with `/mcp`.
3. Describe a rule, e.g. *"Our AI assistant must never place orders."* The `ten-factor-rule` skill starts on its own; you can also type `/ten-factor-rule`.
4. Answer the questions. Claude asks for anything missing:
   - the **sensitive activity** as an FDC3 intent (e.g. `demo.SubmitOrders`)
   - one named **owner**
   - the **agent app ids** the rule covers (e.g. `ai-portfolio-assistant`)
   - the **guidance** it comes from (e.g. FINOS AI Governance Framework)
5. If a rule is too vague to automate, pick **tighten it** or **mark it manual**.
6. You get a summary table and three Gemara JSON documents: control catalog, policy and sensitive activities.

### Use it from another MCP client

Add this to the client's MCP config (for example Claude Desktop's `claude_desktop_config.json`), using your repo path:

```json
{
  "mcpServers": {
    "gemara": {
      "command": "bun",
      "args": ["/path/to/compliance-engine/src/write-rules/mcp-tool/start-mcp-server.ts"]
    }
  }
}
```

The skill is plain Markdown: `src/write-rules/skill/SKILL.md`. Load it into any client that supports skills.

### What the tool takes and returns

`scaffold_gemara_control` input:

| Field | Example | Notes |
|---|---|---|
| `sensitiveActivity` | `{ id: "demo.SubmitOrders", title, description }` | The agent action governed |
| `owner` | `{ name: "Chief Investment Officer", email? }` | One accountable person or role |
| `agentAppIds` | `["ai-portfolio-assistant"]` | Goes in policy scope |
| `control` | `{ id: "apa-ctl-006-execute-prohibit", title, objective, requirements }` | `id` is lower-kebab-case and never changes |
| `control.requirements[]` | `{ text, mode?: "Automated" \| "Manual", parameters? }` | Text names a parameter, never its values |
| `…parameters[]` | `{ id: "blocked-intents", label, description, values: ["demo.SubmitOrders"] }` | Thresholds and lists live only here |
| `guidance` | `[{ id: "FINOS-AIR", title, version, url, entries: ["AIR-PREV-018"] }]` | Where the rule comes from |

Returns `{ gemaraVersion, controlCatalog, policy, sensitiveActivities }`. On failure it returns `isError` with `errors: [{ document, path, message }]`.

### Troubleshooting

| Problem | Fix |
|---|---|
| `cue: command not found` | `brew install cue`, then restart Claude Code |
| `gemara` server missing in `/mcp` | Start Claude Code from the repo root and approve the server |
| Skill doesn't start | Type `/ten-factor-rule`, or check the `.claude/skills/ten-factor-rule` link exists |
| Same error after a retry | CUE shows missing fields only after other errors are fixed, so a second retry is normal |

## Testing

| Level | What it covers | AI |
|---|---|---|
| Unit | A module's public functions (CEL evaluator, aggregator, schema checker) | None |
| Integration | The REST API and MCP tool, with in-memory SQLite | Clef and LLM fakes |
| E2E | The full loop, from rule to traced decision | Real Clef and LLM, run separately |

## Folder map

Planned layout, grouped by feature. Updated as code lands.

| Folder | What's in it |
|---|---|
| `src/engine/` | HTTP server, engine ID config, routes |
| `src/write-rules/` | Plain English to valid Gemara: Ten Factor skill, Gemara MCP tool and Gemara check ([folder guide](src/write-rules/README.md)) |
| `.claude/skills/` | Links to project skills so Claude Code can find them |
| `src/rule-bundles/` | Ingest, converter and rule store |
| `src/decisions/` | Router, Clef adapter, CEL evaluator, aggregator, evidence store |
| `schemas/gemara/` | Gemara v1.6.0 CUE schemas, vendored unchanged (Apache-2.0) |
| `tests/e2e/` | End-to-end suite |
| `docs/` | Spec and decision records (`docs/adr/`) |
