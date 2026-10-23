# 1. Model sensitive activities as Gemara capabilities

Date: 2026-10-22 · Status: Accepted · Issue: #1

## Context

The engine needs a Gemara document for each sensitive activity (an FDC3 intent such as `demo.SubmitOrders`). Gemara v1.6.0 has no schema for this: its [ADR 0009](https://gemara.openssf.org/adrs/0009-sensitive-activities) names sensitive activities as a layer of the model but says it won't ship schemas for them.

Gemara also has no per-control owner field, and CUE accepts any string as `gemara-version`.

## Decision

| Need                    | How we model it                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Sensitive activity      | A `#Capability` in a `CapabilityCatalog`. Capability `id` = the FDC3 intent name.                                         |
| Link control → activity | Each assessment requirement's `applicability` is the activity id, declared in `metadata.applicability-groups`.            |
| Intent or context type  | The capability's `group`: `fdc3-intents` or `fdc3-context-types`.                                                         |
| Named owner             | One catalog and one policy per control. The owner is the catalog `metadata.author` and the policy `contacts.accountable`. |
| Version pin             | Our schema check rejects any `gemara-version` other than `1.6.0`.                                                         |

```mermaid
flowchart LR
    SA[CapabilityCatalog<br/>capability: demo.SubmitOrders] -.same id.- CC[ControlCatalog<br/>requirement applicability: demo.SubmitOrders]
    CC -->|requirement-id| P[Policy<br/>owner, thresholds, lists]
```

## Alternatives rejected

- `#LexiconTerm`: only a definition, with no grouping or ids other documents can point at.
- `#Policy.scope`: plain strings, no ids.
- Adding our own `#SensitiveActivity` CUE definition: forks the standard, and other Gemara tools would not read it.

## Consequences

- Anyone reading our output with plain Gemara tools sees a capability catalog, not a "sensitive activity" type.
- A requirement may apply to a different activity from its control's (a chat rule under an orders control). Every activity the control's requirements name gets its own capability.
- The engine reads the capability group to know whether Clef routed an unknown activity to an intent or a context type. Gemara without these groups falls back to a guess from FDC3's standard context types.
- If Gemara adds a sensitive-activity schema, we switch the scaffolder and the ingest check to it.
