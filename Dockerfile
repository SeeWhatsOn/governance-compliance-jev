# The engine as one image: Bun and the cue CLI for Gemara schema checks.
# The engine is stateless: no database or volume, and every secret comes from env at run time.

FROM cuelang/cue:0.17.1 AS cue

FROM oven/bun:1.4.3-alpine AS deps
WORKDIR /app
COPY package.json bun.lock ./
# --ignore-scripts skips `prepare`, which sets git hooks and needs a git checkout.
RUN bun install --frozen-lockfile --production --ignore-scripts

FROM oven/bun:1.4.3-alpine
WORKDIR /app
COPY --from=cue /usr/bin/cue /usr/local/bin/cue
COPY --from=deps /app/node_modules ./node_modules
COPY package.json index.ts tsconfig.json ./
# The vendored Gemara v1.6.0 CUE schemas: schema checks need no network at run time.
COPY schemas ./schemas
COPY src ./src

ENV PORT=3000
EXPOSE 3000

# busybox wget ships with Alpine; /health needs no key.
HEALTHCHECK --interval=30s --timeout=6s --start-period=10s \
  CMD wget -q -O /dev/null "http://localhost:$PORT/health" || exit 1

# Each decision is one JSON line on stdout; the host's log collector keeps them.
CMD ["bun", "index.ts"]
