import { expect, test } from "bun:test";
import type { RulesFile } from "../../rule-sets/rules-file.ts";
import type { SailExtensionStorage } from "../sail-contract.ts";
import {
  addRuleSet,
  deleteRuleSet,
  editRuleSet,
  setRuleSetEnabled,
  type ChangeResult,
} from "./manage-rule-sets.ts";
import { readRuleSets } from "../stored-settings.ts";

// Stands in for Sail's host storage. A fresh storage over the same values is a remount.
function memoryStorage(values: Record<string, unknown> = {}): SailExtensionStorage {
  return {
    get: async <T>(key: string) => (values[key] ?? null) as T | null,
    set: async (key, value) => {
      values[key] = structuredClone(value);
    },
    remove: async (key) => {
      delete values[key];
    },
  };
}

const portfolioRules: RulesFile = {
  name: "Portfolio assistant",
  rulesHash: `sha256:1a2b3c4d${"0".repeat(56)}`,
  watch: { sourceAppIds: ["ai-portfolio-assistant"], intents: [], contextTypes: [] },
  rules: [
    {
      id: "ar01",
      controlId: "c01",
      question: "Is it advice?",
      thresholds: { block: 0.8, review: 0.5 },
    },
  ],
};

test("pasting a valid rules file stores it, switched on, under an id from its name and hash", async () => {
  const values: Record<string, unknown> = {};

  const result = await addRuleSet(memoryStorage(values), JSON.stringify(portfolioRules));

  expect(result).toEqual({ ok: true, id: "portfolio-assistant-1a2b3c4d" });
  expect(await readRuleSets(memoryStorage(values))).toEqual({
    "portfolio-assistant-1a2b3c4d": {
      id: "portfolio-assistant-1a2b3c4d",
      enabled: true,
      file: portfolioRules,
    },
  });
});

test("pasting the same rules file twice is refused, and the first copy is kept", async () => {
  const values: Record<string, unknown> = {};
  await addRuleSet(memoryStorage(values), JSON.stringify(portfolioRules));
  await setRuleSetEnabled(memoryStorage(values), "portfolio-assistant-1a2b3c4d", false);

  const result = await addRuleSet(memoryStorage(values), JSON.stringify(portfolioRules));

  expect(result).toEqual({
    ok: false,
    errors: ['"Portfolio assistant" is already added, with these same rules.'],
  });
  const sets = await readRuleSets(memoryStorage(values));
  expect(sets["portfolio-assistant-1a2b3c4d"]?.enabled).toBe(false);
});

test("switching a rule set off and on again survives a remount", async () => {
  const values: Record<string, unknown> = {};
  const { id } = (await addRuleSet(memoryStorage(values), JSON.stringify(portfolioRules))) as {
    id: string;
  };

  await setRuleSetEnabled(memoryStorage(values), id, false);
  expect((await readRuleSets(memoryStorage(values)))[id]?.enabled).toBe(false);

  await setRuleSetEnabled(memoryStorage(values), id, true);
  expect((await readRuleSets(memoryStorage(values)))[id]?.enabled).toBe(true);
});

test("editing a rule set saves the new file under the same id and keeps it switched off", async () => {
  const values: Record<string, unknown> = {};
  const id = "portfolio-assistant-1a2b3c4d";
  await addRuleSet(memoryStorage(values), JSON.stringify(portfolioRules));
  await setRuleSetEnabled(memoryStorage(values), id, false);
  const edited = { ...portfolioRules, name: "Portfolio assistant v2" };

  const result = await editRuleSet(memoryStorage(values), id, JSON.stringify(edited));

  expect(result).toEqual({ ok: true, id });
  expect(await readRuleSets(memoryStorage(values))).toMatchObject({
    [id]: { id, enabled: false, file: { name: "Portfolio assistant v2" } },
  });
});

test("editing the rules recomputes the rules hash, and the set keeps its id", async () => {
  const values: Record<string, unknown> = {};
  const id = "portfolio-assistant-1a2b3c4d";
  await addRuleSet(memoryStorage(values), JSON.stringify(portfolioRules));
  const rules = [{ ...portfolioRules.rules[0]!, question: "Is it personal advice?" }];

  // The pasted hash is stale; the saved one must match the edited rules.
  const result = await editRuleSet(
    memoryStorage(values),
    id,
    JSON.stringify({ ...portfolioRules, rules }),
  );

  expect(result).toEqual({ ok: true, id });
  const saved = await readRuleSets(memoryStorage(values));
  expect(saved[id]?.file).toEqual({
    ...portfolioRules,
    rules,
    rulesHash: "sha256:97f94809cfb863418b357af6cee804fa47d8068d458a01f19956731d502694ab",
  });
});

test("an edit that breaks the schema is refused and the saved file stays as it was", async () => {
  const values: Record<string, unknown> = {};
  const id = "portfolio-assistant-1a2b3c4d";
  await addRuleSet(memoryStorage(values), JSON.stringify(portfolioRules));

  const result = await editRuleSet(
    memoryStorage(values),
    id,
    JSON.stringify({ ...portfolioRules, rules: [] }),
  );

  expect(result).toEqual({
    ok: false,
    errors: ["rules: Too small: expected array to have >=1 items"],
  });
  expect((await readRuleSets(memoryStorage(values)))[id]?.file).toEqual(portfolioRules);
});

test("deleting a rule set removes it and leaves the others", async () => {
  const values: Record<string, unknown> = {};
  const other = { ...portfolioRules, name: "Trade desk" };
  await addRuleSet(memoryStorage(values), JSON.stringify(portfolioRules));
  await addRuleSet(memoryStorage(values), JSON.stringify(other));

  const result = await deleteRuleSet(memoryStorage(values), "portfolio-assistant-1a2b3c4d");

  expect(result).toEqual({ ok: true, id: "portfolio-assistant-1a2b3c4d" });
  expect(Object.keys(await readRuleSets(memoryStorage(values)))).toEqual(["trade-desk-1a2b3c4d"]);
});

test("changing a rule set that's gone says so", async () => {
  const storage = memoryStorage();
  const gone: ChangeResult = { ok: false, errors: ["That rule set has already been deleted."] };

  expect(await setRuleSetEnabled(storage, "nope", true)).toEqual(gone);
  expect(await editRuleSet(storage, "nope", JSON.stringify(portfolioRules))).toEqual(gone);
  expect(await deleteRuleSet(storage, "nope")).toEqual(gone);
});

test("pasting text that isn't JSON is refused and stores nothing", async () => {
  const values: Record<string, unknown> = {};

  const result = await addRuleSet(memoryStorage(values), "{ not json");

  expect(result.ok).toBe(false);
  expect(!result.ok && result.errors[0]).toStartWith("This isn't valid JSON");
  expect(values).toEqual({});
});

test("pasting a file that breaks the schema names each problem and where it is", async () => {
  const broken = {
    ...portfolioRules,
    name: "",
    rules: [{ ...portfolioRules.rules[0], thresholds: { block: 2, review: 0.5 } }],
  };
  const values: Record<string, unknown> = {};

  const result = await addRuleSet(memoryStorage(values), JSON.stringify(broken));

  expect(result).toEqual({
    ok: false,
    errors: [
      "name: Too small: expected string to have >=1 characters",
      "rules[0].thresholds.block: Too big: expected number to be <=1",
    ],
  });
  expect(values).toEqual({});
});
