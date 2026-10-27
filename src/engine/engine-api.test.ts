import { afterEach, expect, test } from "bun:test";
import { createFakeClef } from "../decisions/clef/fake-clef.ts";
import type { EngineRoute } from "./engine-routes.ts";
import { startTestEngine, type TestEngine } from "./start-test-engine.ts";

let engine: TestEngine | undefined;

afterEach(async () => {
  await engine?.stop();
  engine = undefined;
});

const whoami: EngineRoute = {
  method: "GET",
  path: "/whoami",
  handle: () => Response.json({ ok: true }),
};

test("GET /health needs no API key and shows the version and the model the engine's Clef is pinned to", async () => {
  engine = await startTestEngine({
    version: "1.2.3",
    deps: { clef: createFakeClef({ model: "clef-fake-1" }).clef },
  });

  const res = await fetch(`${engine.baseUrl}/health`);

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: "ok", version: "1.2.3", clefModel: "clef-fake-1" });
});

test("with an API key set, a missing or wrong key returns 401", async () => {
  engine = await startTestEngine({ apiKey: "key-a", routes: [whoami] });

  const statuses = await Promise.all(
    ["", "Bearer nope", "key-a", "Bearer "].map(
      async (authorization) =>
        (await engine!.request("/whoami", { headers: { authorization } })).status,
    ),
  );

  expect(statuses).toEqual([401, 401, 401, 401]);
});

test("with an API key set, that key is accepted", async () => {
  engine = await startTestEngine({ apiKey: "key-a", routes: [whoami] });

  const res = await engine.request("/whoami", { headers: { authorization: "Bearer key-a" } });

  expect(res.status).toBe(200);
});

test("with no API key set, routes are open to callers that send no key", async () => {
  engine = await startTestEngine({ apiKey: null, routes: [whoami] });

  const res = await engine.request("/whoami", { headers: { authorization: "" } });

  expect(res.status).toBe(200);
});

test("a feature's routes are served at the root, with their path params", async () => {
  engine = await startTestEngine({
    routes: [
      { method: "GET", path: "/echo/:word", handle: (_req, { params }) => Response.json(params) },
    ],
  });

  const res = await engine.request("/echo/hi");

  expect(await res.json()).toEqual({ word: "hi" });
});

test("unknown paths, the old engine-ID paths among them, return 404", async () => {
  engine = await startTestEngine();

  const statuses = await Promise.all(
    ["/nowhere", "/engines/desk-1", "/engines/desk-1/decide"].map(
      async (path) => (await engine!.request(path, { method: "POST" })).status,
    ),
  );

  expect(statuses).toEqual([404, 404, 404]);
});
