# 7. Stateless engine, no database

Date: 2026-10-27 · Status: Accepted · Issue: #6 · Supersedes: [ADR 0002](0002-sqlite-rule-store.md)

## Context

Rules now travel with each check: the Sail extension keeps them in Sail host storage and sends them on every `POST /decide`. The only thing left in SQLite was a decision log and a route to read one decision back (`GET /decisions/{decisionId}`). Nobody calls that route: the caller already gets the whole decision in the `/decide` answer. Keeping the database meant a Fly volume, Litestream, R2 credentials and a single pinned machine, all for data nobody reads back.

## Decision

The engine keeps no state and has no database.

| Need                 | How we do it                                                                  |
| -------------------- | ----------------------------------------------------------------------------- |
| Rules                | Sent with every check; Sail keeps them                                        |
| The decision         | Returned whole by `POST /decide`: outcome, rule ids, scores, `rulesHash`, id  |
| A record of each one | One JSON line per decision on stdout; the host's log collector keeps it       |
| Which rules ran      | `rulesHash` (sha256 of the rules as sent) in the response and the stdout line |
| Health               | `GET /health` is `{"status":"ok"}` while the process answers                  |

```mermaid
flowchart LR
    S[Sail extension<br/>keeps the rules] -->|rules + action| E[Engine<br/>POST /decide]
    E -->|one call| C[Clef]
    E -->|full decision| S
    E -->|one JSON line| O[stdout → host logs]
```

Removed: `src/decisions/decision-log.ts` (`decision_log` table), `GET /engines/{id}/decisions/{decisionId}`, `ENGINE_DB_PATH`, the Litestream config and `LITESTREAM_*` env, and the Fly volume.

## Alternatives rejected

- **Keep the SQLite decision log:** a volume, backups and one pinned machine for a log nobody reads through the engine.
- **Send decisions to an external store:** a new dependency and credentials for a demo; stdout is enough and any host can ship it.

## Consequences

- Any number of engine machines can run; none owns data.
- A decision can't be fetched by id from the engine. The caller keeps the response; an auditor reads the host's logs.
- How long decisions are kept is now the host's log retention, not ours.
