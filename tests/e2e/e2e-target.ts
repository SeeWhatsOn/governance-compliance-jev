import { depsFromEnv } from "../../src/engine/deps-from-env.ts";
import type { EngineDeps } from "../../src/engine/engine-deps.ts";
import { startEngine } from "../../src/engine/start-engine.ts";

// Where the e2e suite sends its calls. With E2E_ENGINE_URL set it is a deployed engine; otherwise it is
// this engine started in-process, wired from env like index.ts (real Clef).

/** The engine under test: an HTTP client for its paths, and how it was started. */
export type E2eTarget = {
  /** The engine's root, e.g. `https://host`; paths such as `/decide` are appended to it. */
  engineUrl: string;
  /** Calls a path under `engineUrl`, with the API key when there is one. */
  request: (path: string, init?: RequestInit) => Promise<Response>;
  /** The in-process engine's deps; null for a deployed engine. */
  local: EngineDeps | null;
  stop: () => Promise<void>;
};

/** Why the e2e suite cannot run (missing settings), or null when it can. */
export function e2eSkipReason(env: Record<string, string | undefined>): string | null {
  // A deployed engine needs nothing more: its API key (E2E_API_KEY) is optional, like the engine's.
  if (env.E2E_ENGINE_URL?.trim()) return null;
  if (env.CLEF_URL?.trim()) return null;
  const missing = ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"].filter(
    (name) => !env[name]?.trim(),
  );
  return missing.length > 0 ? `e2e skipped: set ${missing.join(", ")}` : null;
}

/** True when the target engine needs an API key: always in-process, and when E2E_API_KEY is set for a deployed one. */
export function e2eTargetHasKey(env: Record<string, string | undefined>): boolean {
  return !env.E2E_ENGINE_URL?.trim() || Boolean(env.E2E_API_KEY?.trim());
}

/** Starts the in-process engine, or points at the deployed one. Call `e2eSkipReason` first. */
export function startE2eTarget(env: Record<string, string | undefined>): E2eTarget {
  const remote = env.E2E_ENGINE_URL?.trim();
  if (remote) {
    const engineUrl = remote.replace(/\/+$/, "");
    const send = withKey(env.E2E_API_KEY?.trim() || null);
    return {
      engineUrl,
      request: (path, init) => send(`${engineUrl}${path}`, init),
      local: null,
      stop: async () => {},
    };
  }

  const apiKey = "e2e-key";
  // A real Clef call can take longer than the engine's 2 s default on a cold start.
  const { deps } = depsFromEnv({ ...env, CLEF_TIMEOUT_MS: env.CLEF_TIMEOUT_MS ?? "10000" });
  const server = startEngine({ config: { version: "e2e", apiKey, port: 0 }, deps });
  const engineUrl = server.url.origin;
  const send = withKey(apiKey);
  return {
    engineUrl,
    request: (path, init) => send(`${engineUrl}${path}`, init),
    local: deps,
    async stop() {
      await server.stop(true);
    },
  };
}

function withKey(apiKey: string | null) {
  return (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    if (apiKey !== null) headers.set("authorization", `Bearer ${apiKey}`);
    if (init.body !== undefined) headers.set("content-type", "application/json");
    return fetch(url, { ...init, headers });
  };
}
