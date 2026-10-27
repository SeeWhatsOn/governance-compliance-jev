# governance-compliance-jev

A simple demo of AI agent governance. A control owner writes a rule in plain English, it becomes Gemara, Gemara becomes Jev rules (JSON), and Clef checks every agent action against those rules: **Approve**, **Review** or **Block**, plus which rule fired and why.

> **Status:** starting point. This repo was branched from [compliance-engine](https://github.com/SeeWhatsOn/compliance-engine) and is being cut down to the three-stage demo below. The full CEL-based engine stays in compliance-engine as the production path. See [docs/demo-plan.md](docs/demo-plan.md).

## How it works

Three stages. A person does stage 1 in Claude, checks the rules after stage 2, and stage 3 runs on every agent action.

```mermaid
flowchart LR
    H([Control owner]) -->|plain English| S1[1. Ten Factor skill<br/>in Claude]
    S1 -->|Gemara| S2[2. Upload Gemara<br/>convert to Jev JSON]
    S2 -->|person checks| R[(Saved Jev rules<br/>on the host)]
    A([Agent action<br/>FDC3 activity]) --> S3[3. Engine<br/>rules + action to Clef]
    R --> S3
    S3 --> W[Worst result wins<br/>in code]
    W --> O[Approve / Review / Block<br/>rule + reason]
    O --> L[(Decision log)]
```

| Stage       | Data in       | Data out                   | Who / where                  |
| ----------- | ------------- | -------------------------- | ---------------------------- |
| 1. Describe | Plain English | Gemara (validated)         | Person + Ten Factor skill    |
| 2. Convert  | Gemara        | Jev rules (JSON), saved    | Hosted upload, person checks |
| 3. Decide   | FDC3 activity | Outcome + rule ID + reason | Engine asks Clef             |

### Demo guardrails

Small things that keep the demo honest:

| Guardrail                        | Why                                                              |
| -------------------------------- | ---------------------------------------------------------------- |
| Rules live on the host           | The agent sends only its action, so it can't send weaker rules   |
| Output names the rule and reason | "Blocked by CTL-006 because..." beats a bare "Blocked"           |
| Worst result wins, in code       | Block beats Review beats Approve, decided by code, not the model |
| One log line per decision        | Action, rules version, answer: a basic audit trail               |
| Clef down means Review           | Fails safe                                                       |
| Pinned model, temperature 0      | Same demo input gives the same answer                            |

### Simple demo vs full engine

|                         | This repo (demo)     | compliance-engine (production) |
| ----------------------- | -------------------- | ------------------------------ |
| Who decides             | Clef, with Jev rules | CEL, always                    |
| Rule tests              | None                 | Must pass before approval      |
| Approval and versions   | Person checks once   | Versioned, approver recorded   |
| Same input, same answer | Very likely          | Guaranteed                     |

## Stack

| Layer                  | Choice                                               |
| ---------------------- | ---------------------------------------------------- |
| Runtime, server, tests | [Bun](https://bun.com) (`Bun.serve`, `bun test`)     |
| Language               | Strict TypeScript                                    |
| Governance format      | Gemara v1.6.0, validated with the official `cue` CLI |
| Rule format            | Jev (JSON)                                           |
| Activity format        | [FDC3](https://fdc3.finos.org)                       |
| AI classifier          | Clef (Workers AI, behind an adapter)                 |

## Quick start

```bash
brew install cue   # Gemara schema validation
bun install
bun run mcp        # Gemara MCP tool (stdio), for stage 1
bun test
```

Clef needs `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Without them, every decision is Review.

## Folder map

Copied from compliance-engine. Folders marked **drop** are removed as the demo takes shape.

| Folder                    | What it holds                                 | Demo plan          |
| ------------------------- | --------------------------------------------- | ------------------ |
| `src/write-rules/`        | Ten Factor skill, Gemara MCP tool, CUE checks | Keep (stage 1)     |
| `src/gemara/`             | Shared Gemara types                           | Keep               |
| `src/decisions/clef/`     | Clef adapter and fakes                        | Keep (stage 3)     |
| `src/decisions/cel/`      | CEL compile, evaluate, tests                  | **Drop**           |
| `src/decisions/routing/`  | Intent routing, Clef routing                  | **Drop**           |
| `src/decisions/decide/`   | Decision flow and routes                      | Rework for Jev     |
| `src/decisions/evidence/` | Gemara evaluation log                         | Simplify to a log  |
| `src/rule-bundles/`       | Converter, ingest, versioned rule store       | Rework for stage 2 |
| `src/engine/`             | Server, auth, config                          | Keep               |
| `schemas/`                | Gemara CUE schemas                            | Keep               |
| `docs/`                   | Spec, ADRs, demo plan                         | Keep               |
| `tests/`                  | E2E and smoke tests                           | Rework             |
