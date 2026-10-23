import { expect, test } from "bun:test";
import { readEngineConfig } from "./engine-config.ts";

test("reads engine ID, API keys with their callers' emails, Clef model and port from env", () => {
  const config = readEngineConfig({
    ENGINE_ID: "desk-1",
    ENGINE_API_KEYS: "owner@x.com:key-a, other@y.com:key-b",
    CLEF_MODEL: "clef-2026-09",
    PORT: "4000",
  });

  expect(config).toEqual({
    engineId: "desk-1",
    version: expect.any(String),
    apiKeys: [
      { email: "owner@x.com", key: "key-a" },
      { email: "other@y.com", key: "key-b" },
    ],
    clefModel: "clef-2026-09",
    port: 4000,
  });
});

test("port defaults to 3000 and Clef model to 'unconfigured'", () => {
  const config = readEngineConfig({ ENGINE_ID: "desk-1", ENGINE_API_KEYS: "owner@x.com:key-a" });

  expect(config.port).toBe(3000);
  expect(config.clefModel).toBe("unconfigured");
});

test("throws when ENGINE_ID is missing", () => {
  expect(() => readEngineConfig({ ENGINE_API_KEYS: "owner@x.com:key-a" })).toThrow("ENGINE_ID");
});

test("throws when no API keys are set", () => {
  expect(() => readEngineConfig({ ENGINE_ID: "desk-1", ENGINE_API_KEYS: " , " })).toThrow(
    "ENGINE_API_KEYS",
  );
});

test("throws when a key has no email, or an email has no key", () => {
  for (const keys of ["key-a", "owner@x.com:", ":key-a", "owner@x.com:key-a, key-b"]) {
    expect(() => readEngineConfig({ ENGINE_ID: "desk-1", ENGINE_API_KEYS: keys })).toThrow(
      "email:key",
    );
  }
});

test("throws when PORT is not a number", () => {
  expect(() =>
    readEngineConfig({ ENGINE_ID: "desk-1", ENGINE_API_KEYS: "o@x.com:k", PORT: "abc" }),
  ).toThrow("PORT");
});
