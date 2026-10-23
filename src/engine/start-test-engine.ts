import { Database } from "bun:sqlite";
import type { EngineConfig } from "./engine-config.ts";
import type { EngineDeps } from "./engine-deps.ts";
import type { EngineRoute } from "./engine-routes.ts";
import { startEngine } from "./start-engine.ts";
import { createFakeClef } from "../decisions/clef/fake-clef.ts";
import { createSqliteDecisionLogStore } from "../decisions/evidence/decision-log-store.ts";
import { fakeGemaraConverter } from "../rule-bundles/ingest/fake-gemara-converter.ts";
import { createGemaraSourceStore } from "../rule-bundles/ingest/gemara-source-store.ts";
import { createSqliteRuleStore } from "../rule-bundles/store/sqlite-rule-store.ts";

/** The API key the harness sends unless a test overrides the header. It belongs to `testOwnerEmail`. */
export const testApiKey = "test-api-key";

/** The caller behind `testApiKey`: the accountable person in the example Gemara, so it owns ingested drafts. */
export const testOwnerEmail = "cio@example.com";

/** A second configured key, for a caller who owns nothing (`otherCallerEmail`). */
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

/** Starts the engine on a free port with in-memory SQLite, real stores (rules, Gemara sources, decisions) on it the fake Gemara converter and the Clef fake. */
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
    ruleStore: depOverrides?.ruleStore ?? createSqliteRuleStore(db),
    gemaraSources: depOverrides?.gemaraSources ?? createGemaraSourceStore(db),
    convertGemara: depOverrides?.convertGemara ?? fakeGemaraConverter,
    decisionLog: depOverrides?.decisionLog ?? createSqliteDecisionLogStore(db),
    // A fake with no scores: a Clef-backed requirement goes to Review unless the test sets scores.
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
