# The engine as one image: Bun, the cue CLI for Gemara schema checks, and Litestream for backups.
# The SQLite file lives on a mounted volume (ENGINE_DB_PATH), and every secret comes from env at run time.

FROM cuelang/cue:0.17.1 AS cue
FROM litestream/litestream:0.5.17 AS litestream

FROM oven/bun:1.4.3-alpine AS deps
WORKDIR /app
COPY package.json bun.lock ./
# --ignore-scripts skips `prepare`, which sets git hooks and needs a git checkout.
RUN bun install --frozen-lockfile --production --ignore-scripts

FROM oven/bun:1.4.3-alpine
WORKDIR /app
COPY --from=cue /usr/bin/cue /usr/local/bin/cue
COPY --from=litestream /usr/local/bin/litestream /usr/local/bin/litestream
COPY --from=deps /app/node_modules ./node_modules
COPY package.json index.ts tsconfig.json litestream.yml ./
# The vendored Gemara v1.6.0 CUE schemas: schema checks need no network at run time.
COPY schemas ./schemas
COPY src ./src

ENV PORT=3000 \
    ENGINE_DB_PATH=/data/compliance-engine.sqlite
EXPOSE 3000
# Runs as root: Fly mounts the /data volume root-owned, and the engine must write its database there.

# busybox wget ships with Alpine; /health needs no key and fails when the database can't be read.
HEALTHCHECK --interval=30s --timeout=6s --start-period=10s \
  CMD wget -q -O /dev/null "http://localhost:$PORT/health" || exit 1

# With a backup bucket set: restore the database if the volume is empty, then run the engine under
# Litestream so every write is replicated. Without one (a local run), just start the engine.
CMD ["sh", "-c", "if [ -n \"$LITESTREAM_BUCKET\" ]; then litestream restore -config litestream.yml -if-db-not-exists -if-replica-exists \"$ENGINE_DB_PATH\" && exec litestream replicate -config litestream.yml -exec 'bun index.ts'; else exec bun index.ts; fi"]
