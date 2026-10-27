# 8. One optional bearer key, no engine ID

Date: 2026-10-27 · Status: Accepted · Epic: #5 · Supersedes: the engine ID and per-caller keys in [spec.md](../spec.md), and the `/health` shape in [ADR 0006](0006-host-on-fly.md)

## Context

Every route sat under `/engines/{engineId}`, and `ENGINE_API_KEYS` listed `email:key` pairs so routes knew who called. The engine is now stateless ([ADR 0007](0007-stateless-engine-no-database.md)): one deployment serves one ID, so the ID only adds a setting to get wrong, and nothing uses the caller's email. Sail users had to enter both an ID and a key before the check would run.

## Decision

| Before                                      | Now                                                           |
| ------------------------------------------- | ------------------------------------------------------------- |
| `POST /engines/{id}/decide`                 | `POST /decide`                                                |
| `ENGINE_ID` (required)                      | Gone                                                          |
| `ENGINE_API_KEYS=email:key,...` (required)  | `ENGINE_API_KEY`, one key, optional                           |
| `GET /engines/{id}`: version, Clef model    | Folded into public `GET /health`: status, version, Clef model |
| Decisions carry `engineId`                  | They don't                                                    |
| Sail settings: engine ID + key, both needed | Key only, may be blank; the check runs with no settings saved |

```mermaid
flowchart LR
    R([POST /decide]) --> K{ENGINE_API_KEY set?}
    K -->|no| D[Decide]
    K -->|yes| B{Bearer key matches?<br/>constant-time}
    B -->|yes| D
    B -->|no| U[401]
```

- With no key, `/decide` is open and the engine logs one warning at start-up saying so.
- CORS preflight never needs a key.
- In Sail, a blank key sends no `Authorization` header; a 401 reads "API key rejected".

## Alternatives rejected

- **Keep the engine ID:** one ID per deployment carries no information, only a way to get a 404.
- **Keep per-caller keys with emails:** no route reads the caller, and rotating one shared key is enough for a demo.
- **Always require a key:** local runs and demos then need a secret for no gain; the start-up warning makes an open engine visible.

## Consequences

- An engine started without `ENGINE_API_KEY` is reachable by anyone who can reach its port. Set it for any shared deployment (`fly secrets set ENGINE_API_KEY=…`).
- `/health` now shows the version and Clef model without a key. Neither is a secret.
- Settings saved with an engine ID still read: the ID is ignored.
