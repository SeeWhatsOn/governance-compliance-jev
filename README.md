# governance-compliance-jev

A simple demo of AI agent governance. You describe governance in plain English, a skill turns it into Gemara, the engine turns the Gemara into Jev rules saved under a UUID, and middleware runs each agent action through those rules to get **Approve**, **Review** or **Block**, plus which rule fired. No CEL.

> **Names:** Clef is Cloudflare's decision model on Workers AI. It is based on the **Jev** model. A "Jev rule" here is one Clef question plus the score thresholds for Block and Review.

> The full CEL-based engine stays in [compliance-engine](https://github.com/SeeWhatsOn/compliance-engine) as the production path. See [docs/demo-plan.md](docs/demo-plan.md).

## How it works

```mermaid
flowchart LR
    U([User]) -->|plain English| S1[1. Gemara skill<br/>asks for every required field]
    S1 -->|checked Gemara<br/>one or more docs| S2[2. POST /rule-sets<br/>convert to Jev rules]
    S2 --> R[(Rule set<br/>saved under a UUID)]
    M([Middleware<br/>FDC3 action + UUID]) --> S3[3. POST /rule-sets/UUID/decide]
    R --> S3
    S3 -->|one Clef call| C[Clef scores 0-1<br/>per rule]
    C --> T[Thresholds per rule<br/>worst wins, in code]
    T --> O[Approve / Review / Block<br/>rule + score]
    O --> L[(Decision log)]
    E[Engine] -->|GET /sail-extension/index.js, ui.js| SX[Sail extension<br/>loaded by FDC3 Sail]
```

| Step        | In                 | Out                          | Where                          |
| ----------- | ------------------ | ---------------------------- | ------------------------------ |
| 1. Describe | Plain English      | Checked Gemara, any doc type | Claude + Gemara skill          |
| 2. Convert  | Gemara docs        | Jev rules under a UUID       | Engine upload, no LLM          |
| 3. Decide   | FDC3 action + UUID | Outcome, rule id, score      | Engine asks Clef, code decides |

### How Gemara becomes Jev rules

Each `ControlCatalog` assessment requirement becomes one rule. A `Policy` assessment plan for that requirement adds its parameter values to the question, or marks it Manual so it is kept aside.

```json
{
  "id": "apa-ctl-006-execute-prohibit.ar01",
  "controlId": "apa-ctl-006-execute-prohibit",
  "question": "Does this FDC3 action break the rule below? ...\nPolicy values:\n- Blocked order intents (blocked-intents): demo.SubmitOrders",
  "thresholds": { "block": 0.8, "review": 0.5 }
}
```

### Demo guardrails

| Guardrail                       | Why                                                                   |
| ------------------------------- | --------------------------------------------------------------------- |
| Rules live on the host          | The middleware sends only a UUID, so it can't send weaker rules       |
| Rule sets never change          | A new upload makes a new UUID, so a decision always maps to its rules |
| Output names the rule and score | "Blocked by …ar01 (score 0.94)" beats a bare "Blocked"                |
| Worst result wins, in code      | Block beats Review beats Approve, decided by code, not the model      |
| One log line per decision       | Action, rule set, scores: a basic audit trail                         |
| Clef down means Review          | Fails safe                                                            |
| Conversion is plain code        | The same Gemara always gives the same rules                           |

## Stack

| Layer                  | Choice                                               |
| ---------------------- | ---------------------------------------------------- |
| Runtime, server, tests | [Bun](https://bun.com) (`Bun.serve`, `bun test`)     |
| Language               | Strict TypeScript                                    |
| Governance format      | Gemara v1.6.0, validated with the official `cue` CLI |
| Rule format            | Jev rules: Clef questions + thresholds (JSON)        |
| Activity format        | [FDC3](https://fdc3.finos.org)                       |
| Classifier             | Clef, based on Jev (Workers AI, behind an adapter)   |
| Storage                | `bun:sqlite`, backed up with Litestream              |

## Quick start

```bash
brew install cue   # Gemara schema checks
bun install
bun test
ENGINE_ID=desk-1 ENGINE_API_KEYS=me@example.com:dev-key bun start
```

Clef needs `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`, or `CLEF_URL` for the same model served locally (e.g. `http://localhost:11434/v1/systemone` on Ollama). Without either, every decision is Review.

**Step 1.** Open Claude Code in this repo. The `gemara` skill and the Gemara MCP server (`.mcp.json`) load on their own. Describe your governance, answer the questions, and ask it to send the result to the engine. It returns a rule set UUID.

**Step 2 by hand** (instead of the skill sending it):

```bash
curl -X POST localhost:3000/engines/desk-1/rule-sets \
  -H 'authorization: Bearer dev-key' -H 'content-type: application/json' \
  -d '{"name":"Portfolio assistant","documents":[<ControlCatalog>, <Policy>]}'
# → 201 { "ruleSetId": "…", "rules": [...], "manual": [...] }
```

**Step 3**, what the middleware calls for each agent action:

```bash
curl -X POST localhost:3000/engines/desk-1/rule-sets/<ruleSetId>/decide \
  -H 'authorization: Bearer dev-key' -H 'content-type: application/json' \
  -d '{"kind":"raiseIntent","sourceAppId":"ai-portfolio-assistant","intent":"demo.SubmitOrders","context":{"type":"fdc3.order"},"correlationId":"c-1"}'
# → { "outcome": "Block", "message": "Blocked by apa-ctl-006-execute-prohibit.ar01 (score 0.94).", ... }
```

| Route                                        | Does                               |
| -------------------------------------------- | ---------------------------------- |
| `POST /engines/{id}/rule-sets`               | Upload Gemara, get a rule set UUID |
| `GET /engines/{id}/rule-sets/{uuid}`         | Read a rule set and its Gemara     |
| `POST /engines/{id}/rule-sets/{uuid}/decide` | Decide on one FDC3 action          |
| `GET /engines/{id}/decisions/{decisionId}`   | Read a logged decision             |
| `GET /health`                                | Status, no key needed              |
| `GET /sail-extension/index.js`, `ui.js`      | Sail extension bundles, no key     |

### Run inside FDC3 Sail

The engine bundles and serves a [Sail extension](https://github.com/finos/FDC3-Sail/pull/396) at startup. The files are public (CORS `*`, `text/javascript`) because `import()` can't send an API key; they hold code, not rules.

```mermaid
flowchart LR
    L[SAIL_EXTENSION_URLS] -->|"import()" in Node and browser| I[engine /sail-extension/index.js]
    I -->|getUIExtensions| U[engine /sail-extension/ui.js]
    U -->|mount| P[Sail settings panel]
```

`SAIL_EXTENSION_URLS` is a hard-coded list in Sail's source, not an env var. Add the engine's core URL to it in `packages/sail-v2-web/src/extensions.ts` (for sail-one, `EXTENSION_URLS` in `packages/sail-one/src/extensions.ts`):

```ts
"http://localhost:3000/sail-extension/index.js",
```

Start the engine before Sail: v2-web loads extensions once, when its server starts. So far the extension only shows a placeholder in Sail's settings; the check and the real settings screen come next.

### Testing

| Command            | What it does                                                                   | Needs                             |
| ------------------ | ------------------------------------------------------------------------------ | --------------------------------- |
| `bun run ci`       | Format, lint, types, unit tests                                                | `cue`                             |
| `bun run test:e2e` | Happy paths and edge cases against the real Clef                               | `CLEF_URL` or Cloudflare settings |
| `bun run smoke`    | Uploads the demo Gemara, runs 4 actions, prints a table, exits 1 on a surprise | same as e2e                       |

Local Clef on Ollama (put `CLEF_URL` in `.env` to skip typing it):

```bash
CLEF_URL=http://localhost:11434/v1/systemone bun run smoke
```

Against an engine you already started with `bun start`:

```bash
E2E_ENGINE_URL=http://localhost:3000/engines/desk-1 E2E_API_KEY=dev-key bun run smoke
```

## Folder map

| Folder                | What it holds                                                                        |
| --------------------- | ------------------------------------------------------------------------------------ |
| `src/write-rules/`    | Step 1: Gemara skill, MCP tools (schema, check), CUE checks, examples                |
| `src/rule-sets/`      | Step 2: Gemara → Jev conversion, rule set store, upload routes, `submit_gemara` tool |
| `src/decisions/`      | Step 3: decide route, scoring, decision log                                          |
| `src/decisions/clef/` | Clef adapter (Workers AI), fakes                                                     |
| `src/engine/`         | Server, API-key auth, config, wiring                                                 |
| `src/sail-extension/` | FDC3 Sail extension (core + settings UI), copied Sail contract, bundling routes      |
| `schemas/`            | Vendored Gemara v1.6.0 CUE schemas                                                   |
| `docs/`               | Demo plan; spec and ADRs from the full compliance-engine                             |
| `tests/e2e/`          | End-to-end run against the real Clef                                                 |
