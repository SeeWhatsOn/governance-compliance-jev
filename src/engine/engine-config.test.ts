import { expect, test } from "bun:test";
import { openAccessWarning, readEngineConfig } from "./engine-config.ts";

test("reads the API key and port from env", () => {
  const config = readEngineConfig({ ENGINE_API_KEY: " key-a ", PORT: "4000" });

  expect(config).toEqual({ version: expect.any(String), apiKey: "key-a", port: 4000 });
});

test("port defaults to 3000", () => {
  expect(readEngineConfig({}).port).toBe(3000);
});

test("no API key, or a blank one, means /decide is open", () => {
  expect(readEngineConfig({}).apiKey).toBeNull();
  expect(readEngineConfig({ ENGINE_API_KEY: "  " }).apiKey).toBeNull();
});

test("an open engine gets a start-up warning that says so; a keyed one gets none", () => {
  expect(openAccessWarning(readEngineConfig({}))).toContain("ENGINE_API_KEY is not set");
  expect(openAccessWarning(readEngineConfig({ ENGINE_API_KEY: "key-a" }))).toBeNull();
});

test("throws when PORT is not a number", () => {
  expect(() => readEngineConfig({ PORT: "abc" })).toThrow("PORT");
});
