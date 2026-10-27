import { expect, test } from "bun:test";
import { renderToReadableStream } from "react-dom/server";
import type { RulesFile } from "../../rule-sets/rules-file.ts";
import { ConfigScreen } from "./ConfigScreen.tsx";
import type { SailExtensionStorage } from "../sail-contract.ts";
import { ENGINE_SETTINGS_KEY, RULE_SETS_KEY, type StoredRuleSet } from "../stored-settings.ts";

function memoryStorage(values: Record<string, unknown>): SailExtensionStorage {
  return {
    get: async <T,>(key: string) => (values[key] ?? null) as T | null,
    set: async (key, value) => {
      values[key] = value;
    },
    remove: async (key) => {
      delete values[key];
    },
  };
}

// Waits for storage to be read, so the HTML is the loaded screen rather than "Loading".
async function render(storage: SailExtensionStorage): Promise<string> {
  const stream = await renderToReadableStream(<ConfigScreen storage={storage} />);
  await stream.allReady;
  return new Response(stream).text();
}

function ruleSet(id: string, name: string): StoredRuleSet {
  const file: RulesFile = {
    name,
    rulesHash: `sha256:${"a".repeat(64)}`,
    watch: { sourceAppIds: ["app"], intents: [], contextTypes: [] },
    rules: [
      { id: "ar01", controlId: "c01", question: "Q?", thresholds: { block: 0.8, review: 0.5 } },
    ],
  };
  return { id, enabled: true, file };
}

test("draws what's in storage: engine settings, and every rule set, with no warning for a rule id two sets share", async () => {
  const html = await render(
    memoryStorage({
      [ENGINE_SETTINGS_KEY]: { apiKey: "secret" },
      [RULE_SETS_KEY]: { a: ruleSet("a", "Portfolio"), b: ruleSet("b", "Trade desk") },
    }),
  );

  expect(html).toContain('value="secret"');
  expect(html).not.toContain("Engine ID");
  expect(html).toContain("Portfolio");
  expect(html).toContain("Trade desk");
  // The check names each rule by its set, so a shared rule id is fine.
  expect(html).not.toContain("share rule ids");
});

test("an empty storage shows how to start", async () => {
  const html = await render(memoryStorage({}));

  expect(html).toContain("No rule sets yet");
  expect(html).toContain('value=""');
});
