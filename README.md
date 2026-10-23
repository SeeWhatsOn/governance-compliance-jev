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

| Step               | Data in                      | Data out                                     | Where it lives                                     |
| ------------------ | ---------------------------- | -------------------------------------------- | -------------------------------------------------- |
| 1. Describe a rule | Plain English                | Structured control (activity, owner, policy) | Chat with the Ten Factor skill                     |
| 2. Scaffold        | Structured control           | Gemara control, policy, sensitive activity   | Gemara MCP tool                                    |
| 3. Ingest          | Gemara JSON                  | Validated Gemara, kept as the draft's source | `POST /engines/{id}/gemara` or MCP `submit_gemara` |
| 4. Convert         | Validated Gemara             | Draft bundle: CEL, Clef questions, tests     | Converter                                          |
| 5. Approve         | Draft bundle                 | Live, versioned bundle + approver record     | Rule store                                         |
| 6. Decide          | FDC3 activity                | Approve / Review / Block                     | `POST /engines/{id}/decisions`                     |
| 7. Record          | Decision                     | Gemara evaluation log                        | Evidence store                                     |
| 8. Trace           | Decision ID                  | Control, policy, owner, approver             | `GET /engines/{id}/decisions/{id}`                 |
| 9. Analyse         | Control, outcome, date range | Matching decisions                           | `GET /engines/{id}/decisions`                      |

### What each part does

| Part             | Stage | Job                                                                                                    |
| ---------------- | ----- | ------------------------------------------------------------------------------------------------------ |
| Ten Factor skill | Build | Guides the LLM through Ten Factor Governance so the rule names its activity, owner and policy          |
| Gemara MCP tool  | Build | Turns structured input into Gemara and checks it against the Gemara CUE schemas                        |
| Ingest           | Build | Accepts Gemara JSON over REST or MCP, rejects anything invalid, stores drafts with their source Gemara |
| Converter        | Build | LLM drafts CEL and tests; a draft can't be approved until it compiles and its tests pass               |
| Rule store       | Both  | Append-only, versioned rule bundles with who approved them and when                                    |
| Router           | Run   | Matches an activity to bundles by lookup; asks Clef only for unknowns                                  |
| Clef adapter     | Run   | One place for all Clef (AI classifier) calls; Clef down means Review                                   |
| CEL evaluator    | Both  | Runs each rule. **CEL always makes the final call**, never the AI                                      |
| Aggregator       | Run   | Combines results: Block beats Review beats Approve                                                     |
| Evidence store   | Run   | One Gemara evaluation log per decision, append-only                                                    |

### Where AI is used (and where it isn't)

|                                | AI involved?                                           |
| ------------------------------ | ------------------------------------------------------ |
| Drafting Gemara and CEL        | Yes, the LLM drafts; a person approves                 |
| Reading free text in a message | Yes, Clef gives scores                                 |
| Routing unknown activities     | Yes, Clef picks a category (never approves on its own) |
| The final decision             | **No**, CEL always decides                             |

## Related: AI Portfolio Assistant artifacts

The governance artifacts this engine enforces (Gemara controls, policy, risks, ISO 42001 docs, architecture and demo steps) live in **[ten-factor-governance → ai-portfolio-assistant](https://github.com/risk-first/ten-factor-governance/tree/main/docs/artifacts/finos/ai-portfolio-assistant)**. Use them as the source of rules and test fixtures.

## Stack

| Layer                  | Choice                                               |
| ---------------------- | ---------------------------------------------------- |
| Runtime, server, tests | [Bun](https://bun.com) (`Bun.serve`, `bun test`)     |
| Language               | Strict TypeScript                                    |
| Storage                | SQLite via `bun:sqlite`                              |
| Rule language          | [CEL](https://cel.dev) via `@bufbuild/cel`           |
| Governance format      | Gemara v1.6.0, validated with the official `cue` CLI |
| Activity format        | [FDC3](https://fdc3.finos.org)                       |
| AI classifier          | Clef (behind an adapter, faked in tests)             |
| Hosting                | Docker on Fly.io, Litestream backups to R2           |

## Quick start

```bash
brew install cue   # Gemara schema validation
bun install        # also turns on the pre-commit hook (runs `bun run ci`)
bun run mcp        # start the Gemara MCP tool (stdio)
bun test           # unit + integration tests
bun run typecheck  # type check (bun check)
bun run lint       # oxlint
bun run format     # oxfmt (format:check to only check)
bun run ci         # everything CI and the pre-commit hook run
bun run test:e2e   # full loop with real LLM and Clef; skips without their keys (see Testing)

# start the engine server
ENGINE_ID=desk-1 ENGINE_API_KEYS=cio@example.com:dev-key bun start
curl -H "Authorization: Bearer dev-key" localhost:3000/engines/desk-1
```

| Env variable                                    | Required   | What it sets                                                                                                                                                                                                                                                                      |
| ----------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ENGINE_ID`                                     | Yes        | The one engine ID; every path is `/engines/{ENGINE_ID}/...`. Any other ID returns 404                                                                                                                                                                                             |
| `ENGINE_API_KEYS`                               | Yes        | Comma-separated `email:key` pairs, e.g. `owner@x.com:key1,other@y.com:key2`. Callers send `Authorization: Bearer <key>`; missing or wrong key returns 401. The key's email is the caller: approve, reject and retire act as that email, and anyone but the control owner gets 403 |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | For Clef   | Turn on the real Clef (Workers AI). Set both or neither. Without them Clef-backed rules give Review                                                                                                                                                                               |
| `CLEF_MODEL`                                    | No         | Pinned Clef model: `clef-flash` (default) or `clef`. Shown in engine info ([ADR 0005](docs/adr/0005-clef-model-pinning.md))                                                                                                                                                       |
| `CLEF_TIMEOUT_MS`                               | No         | How long one Clef call may take before it counts as unavailable (default `2000`)                                                                                                                                                                                                  |
| `PORT`                                          | No         | HTTP port (default `3000`)                                                                                                                                                                                                                                                        |
| `ENGINE_DB_PATH`                                | No         | SQLite file (default `compliance-engine.sqlite`)                                                                                                                                                                                                                                  |
| `ANTHROPIC_API_KEY`                             | For ingest | Lets the converter call Claude. Without it `POST /gemara` validates, then answers 503                                                                                                                                                                                             |
| `CONVERTER_MODEL`                               | No         | Claude model the converter drafts with (default `claude-opus-5-5`)                                                                                                                                                                                                                |

Tests never call Claude: they use a scripted LLM fake.

## Submit Gemara (ingest)

```mermaid
sequenceDiagram
    participant Client as REST client or MCP submit_gemara
    participant Ingest as POST /engines/{id}/gemara
    participant Cue as cue vet (Gemara v1.6.0)
    participant Conv as Converter (convertGemara)
    participant Store as Rule store + Gemara sources
    Client->>Ingest: { controlCatalog, policy, sensitiveActivities }
    Ingest->>Cue: Check each document
    alt Schema errors or no accountable email
        Ingest-->>Client: 400 { errors: [{ document, path, message }] }
    else Valid
        Ingest->>Conv: Validated Gemara
        Conv-->>Ingest: Draft bundles with tests and checks
        Ingest->>Store: addDraft per bundle, save source, one transaction
        Ingest-->>Client: 201 { sourceId, drafts, requirements }
    end
```

### How the converter drafts a bundle

```mermaid
flowchart LR
    G[Validated Gemara] --> R{Requirement marked<br/>Manual in policy?}
    R -->|yes| F[Flagged: not automatable]
    R -->|no| L[LLM drafts CEL, declarations,<br/>policy values, Clef questions, tests]
    Prev[(Last rejection reason<br/>for this control)] -.-> L
    L -->|LLM: not automatable, with reason| F
    L --> B[One bundle per control]
    B --> C[Converter checks declarations and<br/>policy against Gemara, compiles CEL,<br/>runs every test]
    C -->|all pass| A[approvable: true]
    C -->|any failure| N[approvable: false<br/>approve answers 409]
```

The LLM only drafts; the converter decides `approvable`. The 201 body has:

| Field            | What it shows                                                                                                                                                                          |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `drafts[]`       | Each stored draft version (CEL, declarations, policy, `clef_questions`, tests) plus `checks: { failures, tests }`                                                                      |
| `requirements[]` | Every requirement: `automated: true` with `usesClef`, `clef` and the exact `clefQuestions`, or `automated: false` with the reason (marked Manual, or the LLM found it not automatable) |

When the owner rejects a draft (`POST .../reject` with body `{ "reason": "..." }`, using the owner's API key), the next submission of that control sends the reason and the rejected CEL and tests to the LLM, so it can fix them.

| Route                                                           | Does                                                                                                                                                                     |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /engines/{id}/gemara`                                     | Body: the three Gemara documents (extra keys such as `gemaraVersion` are ignored). 201 with drafts, 400 with errors, 503 if the converter fails, 500 if `cue` is missing |
| `GET /engines/{id}/rule-bundles/{bundleId}/versions/{v}/gemara` | The Gemara that draft version was made from                                                                                                                              |

The owner of each draft is the policy's first `contacts.accountable[].email`.

For the MCP tool, give the `gemara` server these env variables (it posts to the engine over HTTP). `.mcp.json` passes them through, defaulting to the quick-start engine (`http://localhost:3000`, `desk-1`, `dev-key`):

| Env variable     | What it sets                                                                        |
| ---------------- | ----------------------------------------------------------------------------------- |
| `ENGINE_URL`     | Engine base URL, e.g. `http://localhost:3000`                                       |
| `ENGINE_ID`      | Engine ID                                                                           |
| `ENGINE_API_KEY` | One of the keys in the engine's `ENGINE_API_KEYS` (just the key, without the email) |

## Decide on an activity

```mermaid
sequenceDiagram
    participant Sail as Sail (desktop agent)
    participant API as POST /engines/{id}/decisions
    participant Router as Router (lookup)
    participant Clef as Clef adapter
    participant CEL as CEL evaluator
    participant Log as Decision store
    Sail->>API: { kind, sourceAppId, intent, context, targetAppId?, correlationId }
    API->>Router: Live bundles + their approved Gemara
    Router-->>API: Matched requirements, or unknown
    opt Unknown or invalid, and a policy sets a routing threshold
        API->>Clef: One call: routing question (activities + none) and every candidate rule's questions
        Clef-->>API: Chosen activity + confidence, scores
    end
    alt Still unknown (Clef unsure, none, down, or no threshold)
        API->>Log: Review, engine-activity-routing evaluation
    else Known, or Clef above the policy threshold (routedBy clef)
        opt A matched requirement uses Clef (and Clef was not already asked)
            API->>Clef: One call: intent + context, every question from every matched bundle
            Clef-->>API: Scores by question id, or timeout / unavailable
        end
        API->>CEL: Each matched requirement (actor, intent, context, facts = scores, policy)
        CEL-->>API: Passed / Needs Review / Failed / Not Applicable
        API->>Log: Worst result wins, one Gemara evaluation log
    end
    API-->>Sail: { outcome, decisionId, engineId, message, applied, evaluationLog }
```

| Field           | Notes                                                                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`          | `raiseIntent` (needs `intent`, optional `targetAppId`) or `broadcast`                                                                                          |
| `sourceAppId`   | The engine decides the actor type: an app listed in any live bundle's policy `scope.in.technologies` is an agent; anything else is human                       |
| `context`       | FDC3 context, checked against the FDC3 2.2 context schema (base rules plus the required fields of common standard types); an invalid one is treated as unknown |
| `correlationId` | Caller's ID, echoed back and logged                                                                                                                            |

**Routing.** Known activities are FDC3 2.2 standard intents and context types, plus any listed in a live control's Gemara `applicability`.

| Situation                                                                                  | What happens                                                                                                                  | Outcome                                                                                       |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Known activity                                                                             | Matching rules run; `routedBy: "lookup"`                                                                                      | CEL decides                                                                                   |
| Unknown or invalid, and some policy sets `routing-confidence-above` (0 to 1; highest wins) | Clef gets a routing question (those activities plus `none`) in the same single call as every candidate rule's score questions | See below                                                                                     |
| Clef's confidence is above the chosen activity's threshold                                 | That activity's rules run, and CEL sees the activity as the intent Clef chose; `routedBy: "clef"`                             | CEL decides, but a Passed or Not Applicable with no Clef score behind it becomes Needs Review |
| Clef unsure, picks `none`, is down, or no policy sets a threshold                          | Logged under `engine-activity-routing`                                                                                        | Review                                                                                        |
| A requirement CEL can't evaluate (e.g. a missing input)                                    | Logged with the CEL error                                                                                                     | Review                                                                                        |

The routing guess only picks rules; it never approves on its own. Every routed decision logs a `ClefRouting` evidence entry (choice, confidence, threshold, model, status). `GET /engines/{id}/decisions/{decisionId}` returns the same body later.

**Clef scores.**

| Topic                              | Behaviour                                                                                                                                                                                    |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| When Clef is asked                 | At most once per decision, and only when a matched requirement has `uses_clef` (or routing is needed)                                                                                        |
| What CEL sees                      | Scores as `facts.<question id>`; thresholds stay in the bundle's `policy`                                                                                                                    |
| Timeout, outage or a missing score | Review, never Approve                                                                                                                                                                        |
| Evidence                           | Each Clef-backed assessment log gets a `ClefScores` entry: question set, bundle version (the question set's version), questions, model, scores, status, timings                              |
| Model                              | Cloudflare Workers AI with the pinned model name; it has no fixed weights version, so the log records the model Clef reports plus the time ([ADR 0005](docs/adr/0005-clef-model-pinning.md)) |
| No Cloudflare credentials          | The engine runs with no Clef, so Clef-backed rules give Review                                                                                                                               |

Every Review `message` is one short line naming the control, requirement and cause, e.g. `Needs review: apa-ctl-006-execute-prohibit (ar02) could not be evaluated: no Clef score.` The raw CEL error stays in the evaluation log.

Each entry in `applied` traces back: `controlId`, `bundleId` + `version`, Gemara `catalog` and `policy`, `owner`, `approvedBy`, `approvedAt`.

### Query decisions

`GET /engines/{id}/decisions` lists decisions oldest first as `{ count, decisions }`, without their evaluation logs. Filters combine with AND; an unknown filter or bad value is 400.

| Filter      | Example                        | Matches                                                                                                       |
| ----------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `controlId` | `apa-ctl-006-execute-prohibit` | Decisions whose log evaluated that control. `engine-activity-routing` finds ungoverned and unknown activities |
| `outcome`   | `Review`                       | `Approve`, `Review` or `Block`                                                                                |
| `from`      | `2026-10-23`                   | Decided at or after (date or ISO time)                                                                        |
| `to`        | `2026-10-24T09:00:00Z`         | Decided strictly before                                                                                       |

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

| Need                                          | Install                                     | Check              |
| --------------------------------------------- | ------------------------------------------- | ------------------ |
| [Bun](https://bun.com)                        | `curl -fsSL https://bun.sh/install \| bash` | `bun --version`    |
| [CUE](https://cuelang.org) CLI                | `brew install cue`                          | `cue version`      |
| Packages                                      | `bun install` (in this repo)                | `bun test` passes  |
| [Claude Code](https://claude.com/claude-code) | See its docs                                | `claude --version` |

The Gemara schemas are already in `schemas/gemara/`, so no network is needed to validate.

### Use it in Claude Code

1. Open Claude Code in this repo: `cd compliance-engine && claude`.
2. Approve the `gemara` MCP server when asked (it comes from `.mcp.json`). Check it with `/mcp`.
3. Describe a rule, e.g. _"Our AI assistant must never place orders."_ The `ten-factor-rule` skill starts on its own; you can also type `/ten-factor-rule`.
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

| Field                    | Example                                                                        | Notes                                      |
| ------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------ |
| `sensitiveActivity`      | `{ id: "demo.SubmitOrders", title, description }`                              | The agent action governed                  |
| `owner`                  | `{ name: "Chief Investment Officer", email? }`                                 | One accountable person or role             |
| `agentAppIds`            | `["ai-portfolio-assistant"]`                                                   | Goes in policy scope                       |
| `control`                | `{ id: "apa-ctl-006-execute-prohibit", title, objective, requirements }`       | `id` is lower-kebab-case and never changes |
| `control.requirements[]` | `{ text, mode?: "Automated" \| "Manual", parameters? }`                        | Text names a parameter, never its values   |
| `…parameters[]`          | `{ id: "blocked-intents", label, description, values: ["demo.SubmitOrders"] }` | Thresholds and lists live only here        |
| `guidance`               | `[{ id: "FINOS-AIR", title, version, url, entries: ["AIR-PREV-018"] }]`        | Where the rule comes from                  |

Returns `{ gemaraVersion, controlCatalog, policy, sensitiveActivities }`. On failure it returns `isError` with `errors: [{ document, path, message }]`.

`submit_gemara` takes that output as is and sends it to the engine (see [Submit Gemara](#submit-gemara-ingest)).

### Troubleshooting

| Problem                           | Fix                                                                                     |
| --------------------------------- | --------------------------------------------------------------------------------------- |
| `cue: command not found`          | `brew install cue`, then restart Claude Code                                            |
| `gemara` server missing in `/mcp` | Start Claude Code from the repo root and approve the server                             |
| Skill doesn't start               | Type `/ten-factor-rule`, or check the `.claude/skills/ten-factor-rule` link exists      |
| Same error after a retry          | CUE shows missing fields only after other errors are fixed, so a second retry is normal |

## Testing

| Level       | What it covers                                                                                                     | AI                                |
| ----------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| Unit        | A module's public functions (CEL evaluator, aggregator, schema checker)                                            | None                              |
| Integration | The REST API and MCP tool, with in-memory SQLite                                                                   | Clef and LLM fakes                |
| E2E         | The full loop, from rule to traced decision (`bun run test:e2e`, `*.e2e.ts` files are not picked up by `bun test`) | Real Clef and LLM, run separately |

The e2e suite (`tests/e2e/full-loop.e2e.ts`) scaffolds the demo rule with the MCP tool, has the real converter draft it, approves it, then runs the spec's seam A cases with real Clef and traces a decision to its control and approver.

| Run it against                  | Set                                                                                                        |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| This engine, started in-process | `ANTHROPIC_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`                                       |
| A deployed engine               | `E2E_ENGINE_URL` (e.g. `https://host/engines/desk-1`), `E2E_API_KEY`, `E2E_OWNER_EMAIL` (that key's email) |

Each run uses a fresh control id and retires its bundle at the end, so a deployed engine keeps no live e2e rules. The Clef timeout case only runs in-process.

The pre-commit hook and CI (`.github/workflows/ci.yml`) run `bun run ci`. E2E runs by hand before a PR (see CLAUDE.md).

## Deploy

One Fly.io machine runs the Docker image; the SQLite file sits on a Fly volume and Litestream copies every write to Cloudflare R2 ([ADR 0006](docs/adr/0006-host-on-fly.md)).

```mermaid
flowchart LR
    Boot[Machine starts] --> Empty{Volume empty and<br/>backup exists?}
    Empty -->|yes| Restore[litestream restore]
    Empty -->|no| Run
    Restore --> Run[litestream replicate<br/>-exec bun index.ts]
    Run -->|every write| R2[(R2 bucket)]
```

**First deploy**

```bash
brew install flyctl && fly auth login
fly apps create compliance-engine          # or change `app` in fly.toml
fly volumes create engine_data --size 1 --region lhr
fly secrets set \
  ENGINE_API_KEYS="cio@example.com:$(openssl rand -hex 24)" \
  ANTHROPIC_API_KEY=... CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... \
  LITESTREAM_BUCKET=compliance-engine-backups \
  LITESTREAM_ENDPOINT=https://<cloudflare-account-id>.r2.cloudflarestorage.com \
  LITESTREAM_ACCESS_KEY_ID=... LITESTREAM_SECRET_ACCESS_KEY=...
fly deploy
curl https://compliance-engine.fly.dev/health   # public: {"status":"ok"}
curl -H "Authorization: Bearer <key>" https://compliance-engine.fly.dev/engines/desk-1
```

Make the R2 bucket and an R2 API token (Object Read & Write, that bucket only) in the Cloudflare dashboard first. `ENGINE_ID`, `ENGINE_DB_PATH`, `LITESTREAM_PATH` and `LITESTREAM_REGION` are set in `fly.toml`.

| Env variable                                               | What it sets                                        |
| ---------------------------------------------------------- | --------------------------------------------------- |
| `LITESTREAM_BUCKET`                                        | Backup bucket. Unset means no backups (a local run) |
| `LITESTREAM_ENDPOINT`, `LITESTREAM_REGION`                 | S3 endpoint and region (`auto` for R2)              |
| `LITESTREAM_PATH`                                          | Folder in the bucket                                |
| `LITESTREAM_ACCESS_KEY_ID`, `LITESTREAM_SECRET_ACCESS_KEY` | Bucket credentials                                  |

**Test a restore once:** destroy the volume and machine, create a fresh volume, `fly deploy`, then check that `GET /engines/desk-1/rule-bundles` and `GET /engines/desk-1/decisions` show the earlier data.

**Run the image locally:** `docker build -t compliance-engine . && docker run -p 3000:3000 -v engine-data:/data -e ENGINE_ID=desk-1 -e ENGINE_API_KEYS=cio@example.com:dev-key compliance-engine`.

## Folder map

Planned layout, grouped by feature. Updated as code lands.

| Folder                        | What's in it                                                                                                                                                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/engine/`                 | HTTP server, env config, API-key auth, route wiring (`feature-routes.ts`), production deps from env (`deps-from-env.ts`), the public `GET /health` and the in-process test harness (`start-test-engine.ts`)                                 |
| `src/write-rules/`            | Plain English to valid Gemara: Ten Factor skill, Gemara MCP tool and Gemara check ([folder guide](src/write-rules/README.md))                                                                                                               |
| `.claude/skills/`             | Links to project skills so Claude Code can find them                                                                                                                                                                                        |
| `src/rule-bundles/`           | Ingest, converter and rule store, plus the rule bundle type and id rules they share with the evaluator (`rule-bundle.ts`) and JSON object narrowing (`json-object.ts`)                                                                      |
| `src/rule-bundles/ingest/`    | `POST /gemara` and `submit_gemara` MCP tool: validate, call the converter port (`GemaraConverter` on `EngineDeps.convertGemara`), store drafts with their source Gemara                                                                     |
| `src/rule-bundles/converter/` | The converter: `LlmDrafter` interface (Claude over `fetch`, plus a test fake), bundle assembly, declaration and policy checks against Gemara (`check-draft-inputs.ts`), compile and test checks, retry with the last rejection reason       |
| `src/rule-bundles/store/`     | Append-only SQLite rule store (`RuleStore` interface, [ADR 0002](docs/adr/0002-sqlite-rule-store.md)) and the list, fetch, approve, reject and retire routes                                                                                |
| `src/decisions/`              | The run stage: decide on an FDC3 activity, route it, run CEL, store the evidence                                                                                                                                                            |
| `src/decisions/decide/`       | `POST /decisions`, `GET /decisions` (query) and `GET /decisions/{id}`: request parsing, actor type from policy, the one Clef call (`ask-clef.ts`), CEL input, orchestration (`decide-activity.ts`) and the decision message                 |
| `src/decisions/clef/`         | The Clef adapter interface (`clef.ts`), the Workers AI client (`cloudflare-clef.ts`, [ADR 0005](docs/adr/0005-clef-model-pinning.md)) chosen from env (`clef-from-env.ts`), the test fake, and the stand-in used when no Clef is configured |
| `src/decisions/routing/`      | Live bundles with their approved Gemara (`live-rules.ts`), lookup routing on known intents and context types, FDC3 standard lists, FDC3 context check (`check-fdc3-context.ts`), Clef routing for unknowns (`clef-routing.ts`)              |
| `src/decisions/evidence/`     | Gemara evaluation log builder ([ADR 0004](docs/adr/0004-evaluation-log-shape.md)) and the append-only SQLite decision store                                                                                                                 |
| `src/decisions/cel/`          | CEL compile (name check) and evaluation, bundle test runner, the compile-and-test check (`check-bundle.ts`) the converter runs and approve re-runs, worst-wins aggregation                                                                  |
| `schemas/gemara/`             | Gemara v1.6.0 CUE schemas, vendored unchanged (Apache-2.0)                                                                                                                                                                                  |
| `.github/workflows/`          | CI: format check, lint, type check and tests on every PR                                                                                                                                                                                    |
| `.github/hooks/`              | Pre-commit hook: runs `bun run ci` before every commit                                                                                                                                                                                      |
| `src/gemara/`                 | How our Gemara records things Gemara has no field for, shared by the scaffolder and the engine (`activity-kinds.ts`: intent or context type)                                                                                                |
| `tests/e2e/`                  | The full-loop e2e suite (`full-loop.e2e.ts`) and where it runs: in-process or a deployed engine (`e2e-target.ts`)                                                                                                                           |
| Repo root                     | `Dockerfile`, `fly.toml` and `litestream.yml` for the deploy ([ADR 0006](docs/adr/0006-host-on-fly.md))                                                                                                                                     |
| `docs/`                       | Spec and decision records (`docs/adr/`)                                                                                                                                                                                                     |
