# 4. Evaluation log shape for decisions

Date: 2026-10-23 · Status: Partly superseded by [ADR 0007](0007-stateless-engine-no-database.md) · Issue: #8

> **Partly superseded** by [ADR 0007](0007-stateless-engine-no-database.md): decisions are now one JSON line on stdout, not evaluation logs stored in SQLite.

## Context

The spec says each decision is stored as a Gemara evaluation log "matching the existing `apa-eval-sess-002-001` format". That log does not exist anywhere (risk-first/ten-factor-governance, all branches and history). The closest real examples are the FOSS contribution logs in that repo (Gemara 1.2.0). We pin Gemara v1.6.0, whose `#EvaluationLog` needs at least one evaluation, and at least one assessment log per evaluation.

## Decision

One `EvaluationLog` per decision, built in `src/decisions/evidence/evaluation-log.ts` (types in `gemara-evaluation-log.ts`), following the FOSS logs' layout and checked with `cue vet` in the tests.

```mermaid
flowchart TD
    L[EvaluationLog<br/>metadata.id = decision ID] --> T[target = source app<br/>environment = engine ID]
    L --> E1[evaluation per applied control<br/>result = worst requirement result]
    E1 --> A1[assessment log per matched requirement<br/>requirement + plan, CEL result]
    A1 --> EV[evidence: RuleBundle payload<br/>bundle id, version, approver, owner,<br/>policy values, routedBy, actor]
    L --> E2[no control applied:<br/>engine-activity-routing evaluation]
```

| Field                         | Value                                                                                                                                                                                                                                                                      |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `metadata.id`                 | The decision ID (`dec-<uuidv7>`)                                                                                                                                                                                                                                           |
| `metadata.author`             | `compliance-engine-<engineId>`, type `Software`, engine version                                                                                                                                                                                                            |
| `metadata.mapping-references` | Each applied control's catalog and policy (`metadata.id`, title, version), plus `rule-bundles`                                                                                                                                                                             |
| `target`                      | The source app ID; `environment` is the engine ID                                                                                                                                                                                                                          |
| `evaluations[].control`       | `reference-id` = control catalog id, `entry-id` = control id                                                                                                                                                                                                               |
| `assessment-logs[].plan`      | The policy assessment plan for the requirement, when there is one                                                                                                                                                                                                          |
| `assessment-logs[].steps`     | `route:lookup`, `clef:<question set>` (Clef-backed only), `cel:<requirement id>`                                                                                                                                                                                           |
| `assessment-logs[].evidence`  | `RuleBundle`: bundle id and version, approver and time, control owner, policy values, `routedBy`, actor. Clef-backed requirements add `ClefScores`: question set, bundle id and version, questions, model, scores, status (`answered`, `timeout`, `unavailable`), ask time |
| Result mapping                | Approve = Passed or Not Applicable, Review = Needs Review, Block = Failed                                                                                                                                                                                                  |
| Log `result`                  | Worst across evaluations: Failed, Needs Review, Passed, Not Applicable                                                                                                                                                                                                     |

When no live control applies, the log still needs one evaluation, so it records the engine's own control `engine-activity-routing` (reference `compliance-engine-routing`): **Not Applicable** for a known activity nothing governs, **Needs Review** for an unknown one. Clef routing of unknown activities also logs under this control.

A CEL evaluation error (for example, a missing Clef score) is recorded as **Needs Review** with confidence `Undetermined` and the error as the message. It is never Approve.

Logs are stored append-only in SQLite (`decisions` table, same triggers as the rule store, [ADR 0002](0002-sqlite-rule-store.md)).

## Known activities

Routing treats an intent or context type as known when FDC3 2.2 defines it as standard (`src/decisions/routing/fdc3-standard-activities.ts`) or when a live control's Gemara lists it in a requirement's `applicability`. That is why an agent's `ViewChart` is Approve (known, nothing governs it) while an unheard `demo.*` intent is Review.

## Consequences

- Logs are valid Gemara v1.6.0, but not a byte-for-byte copy of any upstream log: there was none to copy.
- Known lists are partly fixed in code (the FDC3 standard). A policy-held list would need a new Gemara parameter.
