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
bun run index.ts   # start the engine
bun test           # unit + integration tests
bun check          # type check
```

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
| `src/authoring/` | Ten Factor skill and Gemara MCP tool |
| `src/rule-bundles/` | Ingest, converter and rule store |
| `src/decisions/` | Router, Clef adapter, CEL evaluator, aggregator, evidence store |
| `tests/e2e/` | End-to-end suite |
| `docs/` | Spec and decision records (ADRs) |
