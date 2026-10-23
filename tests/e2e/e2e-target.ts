import { Database } from "bun:sqlite";
import { depsFromEnv } from "../../src/engine/deps-from-env.ts";
import type { EngineDeps } from "../../src/engine/engine-deps.ts";
import { startEngine } from "../../src/engine/start-engine.ts";

// Where the e2e suite sends its calls. With E2E_ENGINE_URL set it is a deployed engine; otherwise it is
// this engine started in-process on in-memory SQLite, wired from env like index.ts (real LLM, real Clef).

/** The engine under test: an HTTP client for its `/engines/{engineId}` paths, and how it was started. */
export type E2eTarget = {
  /** e.g. `https://host/engines/desk-1`; paths are appended to it. */
  engineUrl: string;
  engineId: string;
  /** The approver: the caller behind the API key, and the owner the e2e Gemara names. */
  ownerEmail: string;
  /** Calls a path under `engineUrl` with the owner's API key. */
  request: (path: string, init?: RequestInit) => Promise<Response>;
  /** Calls any URL with the owner's API key, e.g. another engine ID on the same host. */
  fetchWithKey: (url: string, init?: RequestInit) => Promise<Response>;
  /** The in-process engine's deps; null for a deployed engine. */
  local: EngineDeps | null;
  stop: () => Promise<void>;
};

/** Why the e2e suite cannot run (missing settings), or null when it can. */
export function e2eSkipReason(env: Record<string, string | undefined>): string | null {
  const missing = (names: string[]) => names.filter((name) => !env[name]?.trim());
  const needed = env.E2E_ENGINE_URL?.trim()
    ? missing(["E2E_API_KEY", "E2E_OWNER_EMAIL"])
    : missing(["ANTHROPIC_API_KEY", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"]);
  return needed.length > 0 ? `e2e skipped: set ${needed.join(", ")}` : null;
}

/** Starts the in-process engine, or points at the deployed one. Call `e2eSkipReason` first. */
export function startE2eTarget(env: Record<string, string | undefined>): E2eTarget {
  const remote = env.E2E_ENGINE_URL?.trim();
  if (remote) {
    const engineUrl = remote.replace(/\/+$/, "");
    const engineId = engineUrl.split("/").pop() ?? "";
    const fetchWithKey = withKey(env.E2E_API_KEY!.trim());
    return {
      engineUrl,
      engineId,
      ownerEmail: env.E2E_OWNER_EMAIL!.trim(),
      request: (path, init) => fetchWithKey(`${engineUrl}${path}`, init),
      fetchWithKey,
      local: null,
      stop: async () => {},
    };
  }

  const ownerEmail = "cio@example.com";
  const apiKey = "e2e-owner-key";
  const engineId = "e2e";
  const db = new Database(":memory:");
  // A real Clef call can take longer than the engine's 2 s default on a cold start.
  const { deps } = depsFromEnv({ ...env, CLEF_TIMEOUT_MS: env.CLEF_TIMEOUT_MS ?? "10000" }, db);
  const server = startEngine({
    config: { engineId, version: "e2e", apiKeys: [{ email: ownerEmail, key: apiKey }], port: 0 },
    deps,
  });
  const engineUrl = `${server.url.origin}/engines/${engineId}`;
  const fetchWithKey = withKey(apiKey);
  return {
    engineUrl,
    engineId,
    ownerEmail,
    request: (path, init) => fetchWithKey(`${engineUrl}${path}`, init),
    fetchWithKey,
    local: deps,
    async stop() {
      await server.stop(true);
      db.close();
    },
  };
}

function withKey(apiKey: string): E2eTarget["fetchWithKey"] {
  return (url, init = {}) => {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${apiKey}`);
    if (init.body !== undefined) headers.set("content-type", "application/json");
    return fetch(url, { ...init, headers });
  };
}
