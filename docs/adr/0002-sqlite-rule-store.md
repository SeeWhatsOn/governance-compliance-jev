# 2. Store rule bundles in SQLite, append-only, behind an interface

Date: 2026-10-22 · Status: Superseded by [ADR 0007](0007-stateless-engine-no-database.md) · Issue: #5

> **Superseded:** the engine is now stateless and has no database. Rules travel with each check.

## Context

The engine keeps every version of every rule bundle, with who approved, rejected or retired it and when. Auditors need that history, so nothing may be overwritten. Tests need a fresh, fast store each run. One engine runs per deployment, so there is one writer.

## Decision

| Need                    | How we do it                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Storage                 | SQLite via `bun:sqlite`: built in, one file, `:memory:` in tests                                                    |
| Swap later              | Code talks to the `RuleStore` type (`src/rule-bundles/store/rule-store.ts`), not to SQLite. Postgres can replace it |
| Never overwrite         | Two insert-only tables. Triggers abort any `UPDATE` or `DELETE`                                                     |
| New version             | `addDraft` inserts the next version number as a new row                                                             |
| Approve, reject, retire | An event row (`approved`, `rejected`, `retired`) with actor, reason and time                                        |
| Status                  | Worked out from the events, never stored                                                                            |
| Who may decide          | Only the control owner (policy `contacts.accountable[].email`), stored on each version row. Anyone else gets 403    |
| Failed checks           | Each version has an `approvable` flag. The converter (#7) sets it false when CEL won't compile or tests fail        |

```mermaid
erDiagram
    rule_bundle_versions ||--o{ rule_bundle_events : "has"
    rule_bundle_versions {
        text bundle_id PK
        int version PK
        text body "bundle JSON"
        text control_owner
        int approvable
        text created_at
    }
    rule_bundle_events {
        int seq PK "order of events"
        text bundle_id FK
        int version FK
        text kind "approved | rejected | retired"
        text actor
        text reason
        text at
    }
```

```mermaid
stateDiagram-v2
    [*] --> draft: addDraft
    draft --> live: approve (owner, approvable)
    draft --> rejected: reject (owner, reason)
    live --> superseded: a newer version is approved
    live --> retired: retire (owner)
```

The live version of a bundle is the one in its latest `approved` event, unless a `retired` event comes after it.

## Alternatives rejected

- **Postgres now:** a server to run for one writer and a demo. The interface keeps the door open.
- **A `status` column updated in place:** loses history and breaks "never overwritten".
- **JSON files on disk:** no transactions, so two approvals could race.

## Consequences

- Reading a status means reading a bundle's events. Fine at our scale (tens of bundles).
- The bundle body is stored as JSON text, typed as the shared `RuleBundle` (`src/rule-bundles/rule-bundle.ts`). The store sets `version`, `approved_by` and `approved_at` itself.
- A retired bundle goes live again only when one of its drafts is approved.
