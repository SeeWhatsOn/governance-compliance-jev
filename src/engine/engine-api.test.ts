import { afterEach, expect, test } from "bun:test";
import { createFakeClef } from "../decisions/clef/fake-clef.ts";
import { startTestEngine, type TestEngine } from "./start-test-engine.ts";

let engine: TestEngine | undefined;

afterEach(async () => {
  await engine?.stop();
  engine = undefined;
});

test("GET /engines/{engineId} returns engine info, with the model the engine's Clef is pinned to", async () => {
  engine = await startTestEngine({
    engineId: "desk-1",
    deps: { clef: createFakeClef({ model: "clef-fake-1" }).clef },
  });

  const res = await engine.request("/engines/desk-1");

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    engineId: "desk-1",
    version: expect.any(String),
    liveBundleCount: 0,
    clefModel: "clef-fake-1",
  });
});

test("any path with a wrong engine ID returns 404", async () => {
  engine = await startTestEngine({ engineId: "desk-1" });

  const paths = ["/engines/desk-2", "/engines/desk-2/gemara", "/engines/desk-2/rule-bundles/x"];
  const statuses = await Promise.all(paths.map(async (p) => (await engine!.request(p)).status));

  expect(statuses).toEqual([404, 404, 404]);
});

const twoKeys = [
  { email: "owner@x.com", key: "key-a" },
  { email: "other@y.com", key: "key-b" },
];

test("a missing or wrong API key returns 401", async () => {
  engine = await startTestEngine({ engineId: "desk-1", apiKeys: twoKeys });

  const missing = await engine.request("/engines/desk-1", { headers: { authorization: "" } });
  const wrong = await engine.request("/engines/desk-1", {
    headers: { authorization: "Bearer nope" },
  });
  const notBearer = await engine.request("/engines/desk-1", {
    headers: { authorization: "key-a" },
  });
  const unknownPath = await engine.request("/nowhere", { headers: { authorization: "" } });

  expect([missing.status, wrong.status, notBearer.status, unknownPath.status]).toEqual([
    401, 401, 401, 401,
  ]);
});

test("any configured API key is accepted, and routes see the email that key belongs to", async () => {
  engine = await startTestEngine({
    engineId: "desk-1",
    apiKeys: twoKeys,
    routes: [
      { method: "GET", path: "/whoami", handle: (_req, { caller }) => Response.json({ caller }) },
    ],
  });

  const res = await engine.request("/engines/desk-1/whoami", {
    headers: { authorization: "Bearer key-b" },
  });

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ caller: "other@y.com" });
});

test("a feature's routes are served under its engine ID", async () => {
  engine = await startTestEngine({
    engineId: "desk-1",
    routes: [
      { method: "GET", path: "/echo/:word", handle: (_req, { params }) => Response.json(params) },
    ],
  });

  const right = await engine.request("/engines/desk-1/echo/hi");
  const wrong = await engine.request("/engines/desk-9/echo/hi");

  expect(await right.json()).toEqual({ engineId: "desk-1", word: "hi" });
  expect(wrong.status).toBe(404);
});

test("GET /health needs no API key and shows only status, never the engine ID", async () => {
  engine = await startTestEngine({ engineId: "desk-1" });

  const res = await fetch(`${engine.baseUrl}/health`);

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: "ok" });
});

test("GET /health answers 503 when the engine can no longer read its database", async () => {
  engine = await startTestEngine({ engineId: "desk-1" });
  engine.deps.db.close();

  const res = await fetch(`${engine.baseUrl}/health`);

  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ status: "unavailable" });
});
