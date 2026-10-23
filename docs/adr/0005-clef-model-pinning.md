# 5. Clef: pin the model name, log what answered

Date: 2026-10-23 · Status: Accepted · Issue: #12

## Context

The spec says the Clef model version is "pinned per bundle and logged as evidence". The real Clef runs on Cloudflare Workers AI, which only offers two model names: `@cf/cloudflare/clef` and `@cf/cloudflare/clef-flash`. There is no version or revision to pin. The reply's `result.model` echoes the name (`"clef-flash"`), and Cloudflare may update the weights behind it at any time.

One decision makes one Clef call carrying every question from every matched bundle, so the model can't differ between bundles in the same decision.

## Decision

Pin the model **name** per engine, and log what answered and when.

```mermaid
flowchart LR
    Env["CLEF_MODEL<br/>(clef-flash default, or clef)"] --> Client[Workers AI client]
    Client --> Info["GET /engines/{id}<br/>clefModel"]
    Client -->|one call per decision| CF[Workers AI]
    CF -->|result.model| Log["ClefScores evidence<br/>model + askedAt / answeredAt"]
```

| What              | How                                                                                                                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pin               | `CLEF_MODEL` must be `clef` or `clef-flash`; anything else stops the engine starting                                                                                               |
| Engine info       | `clefModel` is the running client's pinned model (`deps.clef.model`), so it can't drift from what decisions use                                                                    |
| Evidence          | Each `ClefScores` entry logs the model Clef reports (or the pinned name when it gave no answer) plus `askedAt` and `answeredAt`                                                    |
| Timeout           | `AbortSignal.timeout(CLEF_TIMEOUT_MS)`, default 2000 ms, no retry. Timeout, error status, `success: false` or a garbled reply answer `timeout` / `unavailable`, which gives Review |
| Bad single answer | A score that is missing or outside 0..1, or a routing pick that isn't an option, is left out, so only that requirement goes to Review                                              |

Code: `src/decisions/clef/cloudflare-clef.ts`, `src/decisions/clef/clef-from-env.ts`.

## Alternatives rejected

- **Self-host the open weights** (`Cloudflare/clef` on Hugging Face) at a fixed revision: a true pin, but needs GPU hosting. Out of scope.
- **A model per bundle**: one call per decision means one model per decision. Per-bundle models would need one call per model, against the spec's single-call rule.
- **Put a date in the model string** (e.g. `clef-flash@2026-10-23`): suggests a pin that doesn't exist. The log's timestamps already say when.

## Consequences

- Two decisions on the same input weeks apart may score differently if Cloudflare updates the weights. An auditor can see the model name and time, not the exact weights.
- If Workers AI adds versioned model ids, widen `ClefModel` and keep the rest.
