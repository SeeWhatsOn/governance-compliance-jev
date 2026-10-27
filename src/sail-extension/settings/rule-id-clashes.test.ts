import { expect, test } from "bun:test";
import type { RulesFile } from "../../rule-sets/rules-file.ts";
import { ruleIdClashes } from "./rule-id-clashes.ts";
import type { StoredRuleSet } from "../stored-settings.ts";

function ruleSet(id: string, name: string, ruleIds: string[], enabled = true): StoredRuleSet {
  const file: RulesFile = {
    name,
    rulesHash: `sha256:${"a".repeat(64)}`,
    watch: { sourceAppIds: ["app"], intents: [], contextTypes: [] },
    rules: ruleIds.map((ruleId) => ({
      id: ruleId,
      controlId: "c01",
      question: "Q?",
      thresholds: { block: 0.8, review: 0.5 },
    })),
  };
  return { id, enabled, file };
}

test("warns when two switched-on sets share a rule id", () => {
  const sets = {
    a: ruleSet("a", "Portfolio", ["ar01", "ar02"]),
    b: ruleSet("b", "Trade desk", ["ar02", "ar03"]),
  };

  expect(ruleIdClashes(sets)).toEqual(['Rule "ar02" is in both "Portfolio" and "Trade desk".']);
});

test("names every set that shares the id", () => {
  const sets = {
    a: ruleSet("a", "A", ["ar01"]),
    b: ruleSet("b", "B", ["ar01"]),
    c: ruleSet("c", "C", ["ar01"]),
  };

  expect(ruleIdClashes(sets)).toEqual(['Rule "ar01" is in "A", "B" and "C".']);
});

test("ignores sets that are switched off, and sets with no shared ids", () => {
  const sets = {
    a: ruleSet("a", "A", ["ar01"]),
    b: ruleSet("b", "B", ["ar01"], false),
    c: ruleSet("c", "C", ["ar02"]),
  };

  expect(ruleIdClashes(sets)).toEqual([]);
});
