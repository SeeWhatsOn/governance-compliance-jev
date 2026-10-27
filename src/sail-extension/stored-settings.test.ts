import { expect, test } from "bun:test";
import type { SailExtensionStorage } from "./sail-contract.ts";
import {
  ENGINE_SETTINGS_KEY,
  RULE_SETS_KEY,
  readEngineSettings,
  readRuleSets,
  saveEngineSettings,
  type StoredRuleSet,
} from "./stored-settings.ts";

function memoryStorage(values: Record<string, unknown>): SailExtensionStorage {
  return {
    get: async <T>(key: string) => (values[key] ?? null) as T | null,
    set: async (key, value) => {
      values[key] = value;
    },
    remove: async (key) => {
      delete values[key];
    },
  };
}

const ruleSet: StoredRuleSet = {
  id: "portfolio",
  enabled: true,
  file: {
    name: "Portfolio assistant",
    rulesHash: `sha256:${"a".repeat(64)}`,
    watch: { sourceAppIds: ["ai-portfolio-assistant"], intents: [], contextTypes: [] },
    rules: [
      {
        id: "ar01",
        controlId: "c01",
        question: "Is it advice?",
        thresholds: { block: 0.8, review: 0.5 },
      },
    ],
  },
};

test("reads rule sets keyed by id", async () => {
  const storage = memoryStorage({ [RULE_SETS_KEY]: { portfolio: ruleSet } });
  expect(await readRuleSets(storage)).toEqual({ portfolio: ruleSet });
});

test("missing rule sets read as none", async () => {
  expect(await readRuleSets(memoryStorage({}))).toEqual({});
});

test("drops entries that don't match the shape or whose key isn't their id", async () => {
  const storage = memoryStorage({
    [RULE_SETS_KEY]: { portfolio: ruleSet, other: ruleSet, broken: { id: "broken" } },
  });
  expect(await readRuleSets(storage)).toEqual({ portfolio: ruleSet });
});

test("reads the API key; with none saved it is blank, so the check sends no key", async () => {
  expect(
    await readEngineSettings(memoryStorage({ [ENGINE_SETTINGS_KEY]: { apiKey: "k1" } })),
  ).toEqual({ apiKey: "k1" });
  expect(await readEngineSettings(memoryStorage({}))).toEqual({ apiKey: "" });
});

test("settings saved before the engine ID was dropped still read their API key", async () => {
  const old = { [ENGINE_SETTINGS_KEY]: { engineId: "e1", apiKey: "k1" } };
  expect(await readEngineSettings(memoryStorage(old))).toEqual({ apiKey: "k1" });
});

test("saving engine settings trims them and they read back after a remount", async () => {
  const values: Record<string, unknown> = {};

  const result = await saveEngineSettings(memoryStorage(values), { apiKey: "key\n" });

  expect(result).toEqual({ ok: true });
  expect(await readEngineSettings(memoryStorage(values))).toEqual({ apiKey: "key" });
});

test("a blank API key can be saved, for an engine with none", async () => {
  const values: Record<string, unknown> = {};

  const result = await saveEngineSettings(memoryStorage(values), { apiKey: " " });

  expect(result).toEqual({ ok: true });
  expect(await readEngineSettings(memoryStorage(values))).toEqual({ apiKey: "" });
});
