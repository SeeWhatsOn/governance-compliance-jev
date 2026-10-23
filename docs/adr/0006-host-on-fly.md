# 6. Host the engine on Fly.io with a volume and Litestream

Date: 2026-10-23 · Status: Accepted · Issue: #15

## Context

The engine keeps its rule store and evaluation logs in one SQLite file ([ADR 0002](0002-sqlite-rule-store.md)), so it needs an always-on host with a real disk. The demo runs for a few days.

| Option                | Disk                 | Cost                        | Fit                                     |
| --------------------- | -------------------- | --------------------------- | --------------------------------------- |
| Cloud Run             | Temporary            | Low                         | Loses SQLite on restart                 |
| Cloudflare Containers | Temporary            | Low                         | Loses SQLite on restart                 |
| Durable Objects       | Built-in SQLite      | Low                         | Needs a rewrite away from Bun           |
| Hetzner VPS           | Real disk            | From about €6.49/mo, hourly | We install Docker and keep it running   |
| **Fly.io**            | Volume ($0.15/GB-mo) | About $4/mo                 | Deploys the Dockerfile, volumes, checks |

## Decision

Fly.io, one always-on machine with one volume, the image from our `Dockerfile`, and Litestream replicating the SQLite file to Cloudflare R2.

```mermaid
flowchart LR
    Sail([Callers]) -->|HTTPS + API key| Engine
    subgraph Fly["Fly.io machine"]
        Engine[Bun engine] --> DB[(SQLite on /data volume)]
        LS[Litestream] -->|reads WAL| DB
    end
    LS -->|continuous| R2[(Cloudflare R2 bucket)]
    R2 -.->|restore on an empty volume| DB
```

- On boot, Litestream restores the database if the volume is empty and a backup exists, then runs the engine and replicates every write.
- SQLite runs in WAL mode, which Litestream needs.
- Secrets (API keys, Clef, LLM, R2) are Fly secrets, read from env. Nothing secret is in the image or `fly.toml`.

## Consequences

- One machine only: two would each write their own SQLite file. `fly.toml` turns off auto-stop and auto-start.
- Every engine path needs an API key, and Fly checks can't send a secret. Fly checks the TCP port; the image's `HEALTHCHECK` calls `GET /engines/{engineId}` with a key from inside the container (`src/engine/health-check.ts`).
- The image runs as root, because Fly mounts the volume root-owned.
- Moving to Hetzner later needs only Docker and the same env: the image and Litestream setup don't change.
