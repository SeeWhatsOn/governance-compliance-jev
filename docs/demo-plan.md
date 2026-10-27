# Demo plan

A cut-down version of compliance-engine for demos: governance → Gemara → Jev rules under a UUID → middleware decides with Clef. No CEL. Tracked in [issue #3](https://github.com/SeeWhatsOn/governance-compliance-jev/issues/3).

Clef is Cloudflare's decision model on Workers AI, based on the **Jev** model. A Jev rule is one Clef question plus the thresholds for Block and Review.

## Why a separate demo

The full engine (CEL decides, tested and versioned bundles, approval workflow) is right for production, but nine stages are hard to show in a demo. Three steps tell the story clearly. The full engine becomes the "what this grows into" slide.

```mermaid
flowchart LR
    G[Governance<br/>plain English] -->|Gemara skill| GM[Gemara docs]
    GM -->|upload, convert in code| J[Rule set<br/>UUID]
    A[Agent action] -->|middleware + UUID| C[Clef]
    J --> C
    C -->|scores| T[Thresholds in code]
    T --> O[Approve / Review / Block]
```

## Steps

1. **Describe:** the user talks to Claude with the `gemara` skill. It reads the schema for each document type they need, asks for every required field, and checks the result. Any Gemara type, several documents at once.
2. **Convert:** upload the Gemara to `POST /rule-sets`. Code (no LLM) turns each control requirement into a Clef question, adds policy values, and saves the rules under a new UUID. A person can read them back with `GET /rule-sets/{uuid}`.
3. **Decide:** the middleware sends each agent action to `POST /rule-sets/{uuid}/decide`. One Clef call scores every rule; code applies each rule's thresholds and the worst outcome wins.

## Decisions

| Question                       | Decision                                                     |
| ------------------------------ | ------------------------------------------------------------ |
| Step 2: skill, upload or both? | Engine upload only                                           |
| Rule shape                     | `{ id, controlId, question, thresholds: { block, review } }` |
| Thresholds                     | 0.8 Block, 0.5 Review for every rule, for now                |
| Converter                      | Plain code, so the same Gemara always gives the same rules   |
| Changing rules                 | Upload again for a new UUID; saved rule sets never change    |
| Manual requirements            | Kept in the rule set, never sent to Clef                     |

## Dropped from compliance-engine

CEL, the LLM converter, bundle tests, approval workflow, rule versions, intent routing, actor types, the Gemara-formatted evaluation log, and the control-only `scaffold_gemara_control` tool.

## Risks

| Risk                           | Mitigation                                        |
| ------------------------------ | ------------------------------------------------- |
| Model answers vary             | Pin model, rehearse exact actions                 |
| Prompt injection via free text | Accept for the demo; point to CEL engine if asked |
| Every rule asked every action  | Fine at demo scale; one Clef call per decision    |
