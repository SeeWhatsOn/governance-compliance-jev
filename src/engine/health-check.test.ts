import { afterEach, expect, test } from "bun:test";
import { checkHealth } from "./health-check.ts";
import {
  startTestEngine,
  testApiKey,
  testOwnerEmail,
  type TestEngine,
} from "./start-test-engine.ts";

let engine: TestEngine | undefined;

afterEach(async () => {
  await engine?.stop();
  engine = undefined;
});

function envFor(e: TestEngine, engineId: string) {
  return {
    ENGINE_ID: engineId,
    ENGINE_API_KEYS: `${testOwnerEmail}:${testApiKey}`,
    PORT: new URL(e.baseUrl).port,
  };
}

test("the health check passes when GET /engines/{engineId} answers with the engine's info", async () => {
  engine = await startTestEngine({ engineId: "desk-1" });

  expect(await checkHealth(envFor(engine, "desk-1"))).toEqual({ healthy: true, status: 200 });
});

test("the health check fails when the engine answers anything else", async () => {
  engine = await startTestEngine({ engineId: "desk-1" });

  expect(await checkHealth(envFor(engine, "desk-2"))).toEqual({ healthy: false, status: 404 });
});
