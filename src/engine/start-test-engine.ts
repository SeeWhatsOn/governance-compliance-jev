import type { EngineConfig } from "./engine-config.ts";
import type { EngineDeps } from "./engine-deps.ts";
import type { EngineRoute } from "./engine-routes.ts";
import { startEngine } from "./start-engine.ts";
import { createFakeClef } from "../decisions/clef/fake-clef.ts";

/** The API key the test engine is set with, and the harness sends unless a test overrides the header. */
export const testApiKey = "test-api-key";

/** Overrides for the test engine: any config field, any dep, or the route list. */
export type TestEngineOptions = Partial<EngineConfig> & {
  deps?: Partial<EngineDeps>;
  routes?: EngineRoute[];
};

/** A running in-process engine and an HTTP client for it. */
export type TestEngine = {
  baseUrl: string;
  config: EngineConfig;
  deps: EngineDeps;
  /** Calls the engine over HTTP, sending the test API key by default. */
  request: (path: string, init?: RequestInit) => Promise<Response>;
  stop: () => Promise<void>;
};

/** Starts the engine on a free port with the Clef fake. */
export async function startTestEngine(options: TestEngineOptions = {}): Promise<TestEngine> {
  const { deps: depOverrides, routes, ...configOverrides } = options;
  const config: EngineConfig = {
    version: "0.0.0-test",
    apiKey: testApiKey,
    ...configOverrides,
    port: 0,
  };
  const deps: EngineDeps = {
    // A fake with no scores: every rule goes to Review unless the test sets scores.
    clef: depOverrides?.clef ?? createFakeClef().clef,
    // Silent unless the test listens, so test output isn't full of decision lines.
    log: depOverrides?.log ?? (() => {}),
  };
  const server = startEngine({ config, deps, routes });
  const baseUrl = server.url.origin;

  return {
    baseUrl,
    config,
    deps,
    request(path, init = {}) {
      const headers = new Headers(init.headers);
      if (!headers.has("authorization")) headers.set("authorization", `Bearer ${testApiKey}`);
      return fetch(`${baseUrl}${path}`, { ...init, headers });
    },
    async stop() {
      await server.stop(true);
    },
  };
}
