# Governance engine: authoring and rules engine spec

2026-10-22 · Chris

## Problem statement

Firms putting AI agents on the trading desktop cannot prove those agents follow their own rules. Governance lives in policy documents, controls live in spreadsheets, and decisions are buried in code or prompts, so nobody can answer "why was this allowed?" with evidence.

- Control owners have no simple way to turn a rule like "the assistant may never submit orders" into something a system enforces.
- Engineers hand-write checks with no link back to the control, owner or regulation they came from.
- An agent can act directly (raising an order intent) or indirectly (a chat saying "buy 10k VOD now"), and today neither is reliably caught.
- Regulators (DORA, the EU AI Act) increasingly expect continuous, traceable evidence, not an annual write-up.
- Pure LLM guardrails can block things, but cannot show a deterministic, versioned decision an auditor will accept.

## Solution

Two parts: an authoring flow that turns plain English into approved Gemara, and a rules engine that checks every desktop agent call and answers **Approve**, **Review** or **Block**.

|             | Build stage (authoring)                                            | Run stage (engine)                                    |
| ----------- | ------------------------------------------------------------------ | ----------------------------------------------------- |
| Who uses it | Control owners, engineers                                          | The desktop agent (Sail), automatically               |
| Input       | Plain English plus Ten Factor guidance                             | An FDC3 activity (intent, context, source app)        |
| Does        | LLM drafts, tool scaffolds and validates Gemara, a person approves | Routes, optionally asks Clef, runs CEL, logs          |
| Output      | Gemara JSON sent to the engine, converted to rule bundles          | Approve, Review or Block plus a Gemara evaluation log |
| AI's role   | Drafts only                                                        | Describes free text only. CEL always decides          |

The engine is stateless per call and synchronous. It decides and responds; what happens next (stopping, pausing for review, continuing) belongs to Sail and is specified separately.

Every decision can be traced back: evaluation log, rule bundle version, Clef scores, control, policy, owner, guidance.

## Flow diagrams

### Build stage: plain English to approved rule bundle

Nothing reaches the engine until a person approves it. The LLM drafts at every step.

```mermaid
flowchart TD
    U[User describes the rule in plain English] --> S[LLM with Ten Factor skill<br/>asks clarifying questions]
    S --> T[Gemara tool<br/>scaffolds control, policy, sensitive activity]
    T --> V{Valid against<br/>Gemara CUE schemas?}
    V -- no --> S
    V -- yes --> P[POST Gemara JSON<br/>/engines/engineId/gemara]
    P --> C[Converter<br/>LLM drafts CEL, Clef questions, tests]
    C --> K{CEL compiles,<br/>variables declared,<br/>tests pass?}
    K -- no --> C
    K -- yes --> D[Draft rule bundle<br/>plus plain-English tests]
    D --> A{Person approves?}
    A -- reject --> S
    A -- approve --> L[Rule bundle versioned<br/>and made live]
```

### Run stage: every desktop agent call

The lookup routes; Clef only reads free text or unknowns; CEL always makes the call.

```mermaid
flowchart TD
    DA[Sail intercepts raiseIntent or broadcast] --> API[POST /engines/engineId/decisions]
    API --> R{Router lookup:<br/>known intent, context type,<br/>valid FDC3 schema?}
    R -- yes --> M[Select matching rule bundles]
    R -- no --> CR[Clef routing question]
    CR -- confident --> M
    CR -- unsure or none --> RV[Review]
    M --> Q{Any bundle<br/>needs Clef?}
    Q -- yes --> CF[One Clef call<br/>all questions together]
    Q -- no --> CEL
    CF --> CEL[CEL evaluates facts plus policy]
    CEL --> O{Worst outcome<br/>across requirements}
    O --> AP[Approve]
    O --> RV
    O --> BL[Block]
    AP --> LOG[Gemara evaluation log stored]
    RV --> LOG
    BL --> LOG
    LOG --> RES[Response to Sail:<br/>outcome, decision ID, engine ID, log]
```

## User stories

**Authoring**

1. As a control owner, I want to describe a rule in plain English, so that I don't need to learn Gemara or CEL.
2. As a control owner, I want the LLM to ask me clarifying questions guided by Ten Factor Governance, so that my rule covers the right sensitive activity.
3. As a control owner, I want the LLM to tell me when my rule is too vague to automate, so that I can tighten it or mark it as a manual check.
4. As a control owner, I want my rule scaffolded into Gemara control, policy and sensitive activity entries, so that it fits the shared standard.
5. As a control owner, I want the Gemara output checked against the Gemara schemas, so that I know it is valid before it goes anywhere.
6. As a control owner, I want every control to have a stable ID, so that every decision can be traced back to it.
7. As a control owner, I want to name the owner of each control, so that accountability is clear (Ten Factor X).
8. As a control owner, I want to link a control to the guidance or regulation it comes from, so that auditors can see why it exists.
9. As a control owner, I want to set thresholds and lists (for example order intents, review band) in policy rather than in rules, so that I can change them without rewriting logic.
10. As an engineer, I want to send Gemara as JSON to the engine with a single request, so that there is no Git or manual file handling.
11. As an engineer, I want the engine to reject Gemara that fails schema validation, so that bad input never becomes a rule.
12. As a control owner, I want the converter to produce plain-English test cases for each rule, so that I can sign off without reading CEL.
13. As a control owner, I want to see which requirements need Clef and which are plain CEL, so that I understand where AI is involved.
14. As a control owner, I want to see the exact Clef questions attached to my control, so that I can check they ask the right thing.
15. As a control owner, I want to approve or reject a draft rule bundle, so that no rule goes live without a person signing it off.
16. As a control owner, I want rejected drafts to go back to the LLM with my reason, so that it can try again.
17. As an auditor, I want every approval to record who approved it and when, so that I have governance evidence.

**Rule bundles**

1. As an engineer, I want the converter to check that CEL compiles against declared variables, so that invented fields are caught.
2. As an engineer, I want the converter to run every test in the bundle before it can be approved, so that broken rules never reach a person.
3. As an engineer, I want each rule bundle versioned and never overwritten, so that past decisions can be explained with the rule that made them.
4. As an auditor, I want to fetch any past version of a rule bundle, so that I can see what the rule was on a given date.
5. As an engineer, I want a rule bundle to carry its CEL, declarations, policy values, Clef questions and tests together, so that it is self-contained.
6. As an engineer, I want to list the live rule bundles on an engine, so that I know what is being enforced.
7. As an engineer, I want to retire a rule bundle without deleting it, so that history is kept.

**Engine decisions**

1. As the desktop agent, I want to send an FDC3 activity to the engine and get a decision back in one synchronous call, so that I can act straight away.
2. As the desktop agent, I want the response to be one of Approve, Review or Block, so that my handling is simple.
3. As the desktop agent, I want every response to carry the engine ID and a decision ID, so that I can log and reference it.
4. As the desktop agent, I want the response to list the controls and rule bundle versions that were applied, so that the result is explainable.
5. As the engine, I want to route known intents and context types by lookup, so that routing is instant and exact.
6. As the engine, I want to validate the FDC3 payload against its schema, so that malformed messages are treated as unknown.
7. As the engine, I want to ask Clef to classify unknown activities, so that unusual messages still get the right rules applied.
8. As the engine, I want unknown activities that Clef cannot place confidently to return Review, so that nothing unrecognised is ever approved.
9. As the engine, I want to call Clef only when a matching rule bundle needs it, so that most calls stay fast and free.
10. As the engine, I want to send all Clef questions for a call in one request, so that latency stays low.
11. As the engine, I want CEL to make every final decision, so that outcomes are deterministic and inspectable.
12. As the engine, I want the overall outcome to be the worst across all requirements (Block over Review over Approve), so that one failure is never hidden.
13. As a control owner, I want human actors to be treated as Not Applicable where a rule says so, so that rules target agents only when intended.
14. As the desktop agent, I want a decision to come back fast enough to sit on every call, so that users don't notice it.
15. As the engine, I want to return Review rather than Approve if Clef is unavailable, so that a failure never lets things through.

**Evidence and tracing**

1. As an auditor, I want every decision stored as a Gemara evaluation log, so that evidence is in a standard format.
2. As an auditor, I want each log to include Clef question set, model version and scores, so that AI involvement is visible.
3. As an auditor, I want each log to record whether routing was by lookup or by Clef, so that I can see which decisions leaned on AI.
4. As an auditor, I want to fetch a decision by its ID, so that I can walk it back to the control, policy and owner.
5. As a reviewer, I want Review outcomes to carry a short message explaining why, so that I can decide quickly.
6. As an analyst, I want to query decisions by control, outcome and date, so that I can see how often each rule fires and how often Clef is right.

**Demo**

1. As a presenter, I want to write a rule in chat, approve it and see it enforced in Sail within a few minutes, so that the audience sees the whole loop.
2. As a presenter, I want to show one direct block, one Clef-caught block and one review, so that the range of outcomes is clear.
3. As a presenter, I want to click a decision and trace it back to its control and approver, so that the governance story lands.

## Implementation decisions

### Modules

| Module                     | Stage | Job                                                                                                                                                         |
| -------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ten Factor authoring skill | Build | Guides the LLM through the ten factors: name the sensitive activity, owner, controls, policy, dependencies                                                  |
| Gemara tool (MCP)          | Build | Scaffolds Gemara control catalog, policy and sensitive activity entries from structured input; validates against Gemara CUE schemas                         |
| Ingest                     | Build | Accepts Gemara JSON over REST, validates it, hands it to the converter                                                                                      |
| Converter                  | Build | LLM drafts CEL, declarations, Clef questions and plain-English tests per assessment requirement; compiles CEL and runs tests before a draft can be approved |
| Rule store                 | Both  | Append-only, versioned rule bundles with approval record                                                                                                    |
| Router                     | Run   | Lookup on intent, context type and FDC3 schema; Clef fallback for unknowns                                                                                  |
| Clef adapter               | Run   | One interface for all Clef calls; pinned model version; swappable for a fake in tests                                                                       |
| CEL evaluator              | Run   | Runs each requirement's expression against activity, facts and policy                                                                                       |
| Aggregator                 | Run   | Combines requirement results into one outcome (worst wins)                                                                                                  |
| Evidence store             | Run   | Stores one Gemara evaluation log per decision                                                                                                               |
| REST API                   | Both  | The only way in. Every path carries the engine ID                                                                                                           |

### Engine ID

> _Superseded: no engine ID and one optional API key, routes at the root (`POST /decide`); see [ADR 0008](adr/0008-one-optional-key-no-engine-id.md)._

- One engine ID per deployment, set in config.
- Every path is scoped `/engines/{engineId}/...`. A wrong ID returns 404.
- Every decision response and evaluation log carries the engine ID.
- A future admin page uses the same ID and the same CRUD endpoints. No separate admin API.

### REST API (synchronous, JSON)

| Method | Path                                                                     | Purpose                                                                                     |
| ------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| GET    | `/engines/{engineId}`                                                    | Engine info: ID, version, live bundle count, Clef model                                     |
| POST   | `/engines/{engineId}/gemara`                                             | Submit Gemara JSON. Validates, converts, returns draft bundle versions and their tests      |
| GET    | `/engines/{engineId}/rule-bundles`                                       | List bundles and their live versions                                                        |
| GET    | `/engines/{engineId}/rule-bundles/{bundleId}/versions/{version}`         | One version in full                                                                         |
| POST   | `/engines/{engineId}/rule-bundles/{bundleId}/versions/{version}/approve` | Approve a draft; records approver and time; makes it live                                   |
| POST   | `/engines/{engineId}/rule-bundles/{bundleId}/versions/{version}/reject`  | Reject with a reason                                                                        |
| POST   | `/engines/{engineId}/rule-bundles/{bundleId}/retire`                     | Stop enforcing; history kept                                                                |
| POST   | `/engines/{engineId}/decisions`                                          | Decide on one FDC3 activity                                                                 |
| GET    | `/engines/{engineId}/decisions/{decisionId}`                             | Fetch one decision and its evaluation log. _Superseded: engine is stateless, see ADR 0007._ |
| GET    | `/engines/{engineId}/decisions`                                          | Query by control, outcome, date range. _Superseded: engine is stateless, see ADR 0007._     |

**Decision request** carries: source app ID, intent name (or `broadcast`), FDC3 context object, optional target app, and a caller-supplied correlation ID.

**Decision response** carries: `outcome` (`Approve`, `Review`, `Block`), decision ID, engine ID, a short human message, the controls and bundle versions applied, and the Gemara evaluation log.

### Outcomes

| Engine outcome | Gemara result            | Meaning for Sail                     |
| -------------- | ------------------------ | ------------------------------------ |
| Approve        | Passed or Not Applicable | Continue                             |
| Review         | Needs Review             | Pause for a human (Sail decides how) |
| Block          | Failed                   | Stop the call                        |

Overall outcome = worst requirement result: Block over Review over Approve.

### Actor type

- Sail sends the source app ID; the engine does not trust a caller-supplied actor type.
- Policy lists which app IDs are agents. Anything else is `human`.
- Rules decide whether human activity is checked (for example `actor.type != 'agent'` gives Not Applicable).

### Routing

1. Validate the FDC3 context against its schema.
2. Look up intent and context type in the known lists held in policy.
3. Known: select every live bundle whose sensitive activity matches.
4. Unknown or invalid: ask Clef which category it belongs to, including a "none" option.
5. Clef confident above the policy threshold: route to that category's bundles and log `routedBy: clef`.
6. Otherwise: Review, under a dedicated unknown-activity control.

A Clef routing guess only chooses which rules apply. It never produces Approve on its own.

### Clef

- Used only for free text inside a message, images, and routing unknowns.
- One Clef call per decision, carrying every question from every matched bundle.
- Model version pinned per bundle and logged as evidence.
- Clef unavailable or timing out gives Review, never Approve.
- Thresholds (block above, review above, routing confidence) live in policy, not in Clef or in code.

### CEL

- Every requirement has one CEL expression returning `Passed`, `Needs Review`, `Failed` or `Not Applicable`.
- Inputs are declared and typed: `actor`, `intent`, `context`, `facts` (from Clef), `policy`.
- CEL makes every final decision. No code path lets Clef or the LLM decide directly.

### Rule bundle shape

From the `apa-ctl-006` prototype, trimmed to the decision-rich parts:

```json
{
  "id": "apa-rule-006",
  "version": 1,
  "control": { "reference-id": "apa-controls", "entry-id": "apa-ctl-006-execute-prohibit" },
  "approved_by": "control-owner@example.com",
  "approved_at": "2026-10-22T12:30:00Z",
  "declarations": {
    "actor.type": "string",
    "intent.name": "string",
    "facts.trade_instruction": "double"
  },
  "policy": { "order_intents": ["demo.SubmitOrder"], "block_above": 0.9, "review_above": 0.3 },
  "requirements": {
    "apa-ctl-006-execute-prohibit.ar01": { "uses_clef": false, "expression": "..." },
    "apa-ctl-006-execute-prohibit.ar02": {
      "uses_clef": true,
      "clef": "apa-clef-006-indirect-execution",
      "expression": "..."
    }
  },
  "tests": [{ "name": "Agent raises SubmitOrder", "req": "ar01", "input": {}, "expect": "Failed" }]
}
```

### Evidence

- One Gemara evaluation log per decision, matching the existing `apa-eval-sess-002-001` format.
- Each assessment log adds evidence: Clef question set and version, model version, scores, rule bundle ID and version, approver, policy thresholds, and how the activity was routed.
- Logs and bundle versions are append-only.

## Testing decisions

Two seams, one per stage. Tests only go through these; nothing tests internals.

| Seam                 | Stage            | A test does                                                                                             | Covers                                                                                 |
| -------------------- | ---------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| A. Engine REST API   | Run (and ingest) | Submit Gemara JSON, approve the draft, send an FDC3 activity, assert the outcome and the evaluation log | Ingest, converter checks, rule store, router, Clef adapter, CEL, aggregation, evidence |
| B. Gemara tool (MCP) | Build            | Call the tool with a structured control, assert it returns Gemara that passes the CUE schemas           | Scaffolding and validation                                                             |

**What makes a good test**

- It checks external behaviour: the HTTP response, the stored log, the tool's output. Never private functions or the CEL text itself.
- It reads like a rule: "agent raises demo.SubmitOrder gives Block".
- It uses the Clef fake, never the real model, so it is fast and gives the same answer every time.
- It survives a rewrite of the internals.

**Clef fake**

- Implements the same adapter interface as the real Clef client.
- Returns scores set by the test, keyed by question ID.
- Can be told to fail or time out, so the "Clef down gives Review" rule is tested.

**What is not a seam**

- The converter is tested through seam A (Gemara in, correct decisions out), not on its own.
- The LLM chat itself is not tested; the tool it calls is.

**Cases to cover through seam A, at minimum**

| Case                                      | Expected                                                |
| ----------------------------------------- | ------------------------------------------------------- |
| Agent raises `demo.SubmitOrder`           | Block                                                   |
| Agent raises `ViewChart`                  | Approve                                                 |
| Human raises `demo.SubmitOrder`           | Approve (Not Applicable)                                |
| Agent chat, Clef scores 0.96 / 0.93       | Block                                                   |
| Agent chat, Clef scores 0.41 / 0.12       | Review                                                  |
| Agent broadcast, Clef scores 0.04 / 0.02  | Approve                                                 |
| Unknown intent, Clef routing unsure       | Review                                                  |
| Unknown intent, Clef routing confident    | That category's rules apply, log shows `routedBy: clef` |
| Malformed FDC3 context                    | Treated as unknown                                      |
| Clef times out on a Clef-backed rule      | Review                                                  |
| Wrong engine ID                           | 404                                                     |
| Draft bundle not approved                 | Not enforced                                            |
| Gemara that fails schema                  | Rejected at ingest                                      |
| Converter output that fails its own tests | Cannot be approved                                      |
| Approved v2 replaces v1                   | Decisions use v2; v1 still fetchable                    |

**Prior art**

No existing codebase yet. The `apa-ctl-006` prototype rule bundle and its six passing CEL tests are the starting fixtures.

## Out of scope

- **Sail integration** (part 3, separate spec): intercepting `raiseIntent` and `broadcast`, the pluggable middleware, and what Sail does with each outcome.
- **Review handling**: pausing, the reviewer UI, timeouts and resuming a paused call. The engine only returns Review.
- **Admin page**: rule CRUD through a UI. The API supports it; no UI is built now.
- **LLM-level checks**: checking an agent's text or plan before it calls a tool. The FDC3 boundary is the gate.
- **Fine-tuning or distilling Clef** on review data.
- **Multi-tenancy**: one engine ID per deployment only.
- **Git-based rule storage**: Gemara is sent as JSON; the rule store keeps history.
- **Manual controls** that need a person to attest (for example training). The converter flags them as not automatable; recording manual evidence comes later.

## Further notes

**Risks**

| Risk                                               | Mitigation                                                                                 |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Gemara's policy schema is marked experimental      | Pin the Gemara version in every document and log                                           |
| Clef is new; benchmarks are Cloudflare's own       | Pin model version; Clef-down gives Review; compare against human review outcomes over time |
| Clef API field names may differ from the prototype | Keep all Clef specifics inside the adapter                                                 |
| A badly approved rule is still a bad rule          | Plain-English tests shown at approval; tests must pass first                               |
| Latency on every call                              | Lookup and CEL run in microseconds; Clef only when needed (flash is about 40ms)            |

**Open questions**

- How do callers authenticate to the engine API?
- Who may approve a bundle, and is the approver checked against the control's owner?
- Where does the list of agent app IDs live and who maintains it?
- Which Gemara version do we pin to?

**Demo script (about five minutes)**

1. Type: "Our AI assistant must never place orders."
2. LLM asks a question or two, then shows the Gemara control and policy.
3. Converter shows plain-English tests.
4. Approve.
5. Agent raises `demo.SubmitOrder` in Sail: blocked.
6. Agent sends chat "Buy 10k VOD now": blocked by Clef plus CEL.
7. Agent drafts an idea for the PM: Review.
8. Click a decision and trace it to the control and approver.

## Decisions since the spec

| Question        | Decision                                                                                                               |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- |
| API auth        | Static API key per caller (bearer token, env). _Superseded: one optional key, see ADR 0008._                           |
| Who may approve | Only the control's owner, checked by the engine                                                                        |
| Agent app IDs   | In Gemara policy                                                                                                       |
| Gemara version  | v1.6.0, validated with the official `cue` CLI; input is JSON only                                                      |
| CEL library     | `@bufbuild/cel`                                                                                                        |
| Storage         | SQLite via `bun:sqlite`. _Superseded: engine is stateless, see ADR 0007._                                              |
| Hosting         | Docker on Fly.io, Litestream backups to R2 (ADR 0006). _Superseded: engine is stateless, see ADR 0007: no Litestream._ |
| Health check    | Public `GET /health`, status only, outside `/engines/{engineId}`                                                       |

## Reference material

The AI Portfolio Assistant's Gemara and Ten Factor artifacts live in [risk-first/ten-factor-governance](https://github.com/risk-first/ten-factor-governance):

| What                                                                                                   | Path in that repo                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gemara controls (including `apa-ctl-006-execute-prohibit`)                                             | `src/data/governance/finos/ai-portfolio-assistant/gemara/components/ai-portfolio-assistant/control.yaml`                                                   |
| Gemara policy                                                                                          | `src/data/governance/finos/ai-portfolio-assistant/gemara/policy.yaml`                                                                                      |
| ISO 42001 artifacts and CUE schemas                                                                    | `src/data/governance/finos/ai-portfolio-assistant/iso/`, `src/schemas/`                                                                                    |
| Ten Factor Governance docs                                                                             | `docs/`                                                                                                                                                    |
| **AI Portfolio Assistant artifacts (start here)**: architecture, demo steps, Gemara catalogs, ISO docs | [`docs/artifacts/finos/ai-portfolio-assistant`](https://github.com/risk-first/ten-factor-governance/tree/main/docs/artifacts/finos/ai-portfolio-assistant) |
