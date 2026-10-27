import { Database } from "bun:sqlite";
import type { EngineConfig } from "./engine-config.ts";
import type { EngineDeps } from "./engine-deps.ts";
import type { EngineRoute } from "./engine-routes.ts";
import { startEngine } from "./start-engine.ts";
import { createFakeClef } from "../decisions/clef/fake-clef.ts";
import { createSqliteDecisionLog } from "../decisions/decision-log.ts";
import { createSqliteRuleSetStore } from "../rule-sets/rule-set-store.ts";

/** The API key the harness sends unless a test overrides the header. It belongs to `testOwnerEmail`. */
export const testApiKey = "test-api-key";

/** The caller behind `testApiKey`, recorded as who uploaded a rule set. */
export const testOwnerEmail = "cio@example.com";

/** A second configured key, for a second caller (`otherCallerEmail`). */
export const otherApiKey = "other-api-key";

/** The caller behind `otherApiKey`. */
export const otherCallerEmail = "intern@example.com";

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

/** Starts the engine on a free port with in-memory SQLite, the real stores on it and the Clef fake. */
export async function startTestEngine(options: TestEngineOptions = {}): Promise<TestEngine> {
  const { deps: depOverrides, routes, ...configOverrides } = options;
  const config: EngineConfig = {
    engineId: "test-engine",
    version: "0.0.0-test",
    apiKeys: [
      { email: testOwnerEmail, key: testApiKey },
      { email: otherCallerEmail, key: otherApiKey },
    ],
    ...configOverrides,
    port: 0,
  };
  const db = depOverrides?.db ?? new Database(":memory:");
  const deps: EngineDeps = {
    db,
    ruleSets: depOverrides?.ruleSets ?? createSqliteRuleSetStore(db),
    decisionLog: depOverrides?.decisionLog ?? createSqliteDecisionLog(db),
    // A fake with no scores: every rule goes to Review unless the test sets scores.
    clef: depOverrides?.clef ?? createFakeClef().clef,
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
      deps.db.close();
    },
  };
}
