import { afterEach, expect, test } from "bun:test";
import { createFakeClef } from "../decisions/clef/fake-clef.ts";
import { startTestEngine, type TestEngine } from "./start-test-engine.ts";

// What /decide does with a good key or no key at all is in decision-api.test.ts.

let engine: TestEngine | undefined;

afterEach(async () => {
  await engine?.stop();
  engine = undefined;
});

test("GET /health needs no API key and shows the version and the model the engine's Clef is pinned to", async () => {
  engine = await startTestEngine({
    version: "1.2.3",
    deps: { clef: createFakeClef({ model: "clef-fake-1" }).clef },
  });

  const res = await fetch(`${engine.baseUrl}/health`);

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: "ok", version: "1.2.3", clefModel: "clef-fake-1" });
});

test("with an API key set, POST /decide with a missing or wrong key returns 401", async () => {
  engine = await startTestEngine({ apiKey: "key-a" });

  const statuses = await Promise.all(
    ["", "Bearer nope", "key-a", "Bearer "].map(
      async (authorization) =>
        (await engine!.request("/decide", { method: "POST", headers: { authorization } })).status,
    ),
  );

  expect(statuses).toEqual([401, 401, 401, 401]);
});
