import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { RuleSetCard } from "./RuleSetCard.tsx";
import type { StoredRuleSet } from "../stored-settings.ts";

const set: StoredRuleSet = {
  id: "portfolio-assistant-1a2b3c4d",
  enabled: false,
  file: {
    name: "Portfolio assistant",
    rulesHash: `sha256:1a2b3c4d${"0".repeat(56)}`,
    watch: {
      sourceAppIds: ["ai-portfolio-assistant"],
      intents: ["ViewChart"],
      contextTypes: [],
    },
    rules: [
      {
        id: "ar01",
        controlId: "c01",
        question: "Advice?",
        thresholds: { block: 0.8, review: 0.5 },
      },
      { id: "ar02", controlId: "c01", question: "Leak?", thresholds: { block: 0.9, review: 0.6 } },
    ],
  },
};

const noop = async () => ({ ok: true as const, id: set.id });

test("shows the name, rule count, watch list and an unticked switch for a set that's off", () => {
  const html = renderToStaticMarkup(
    <RuleSetCard set={set} onToggle={noop} onSave={noop} onDelete={noop} />,
  );

  expect(html).toContain("Portfolio assistant");
  expect(html).toContain("2 rules");
  expect(html).toContain("ai-portfolio-assistant");
  expect(html).toContain("ViewChart");
  expect(html).toMatch(/<input type="checkbox"(?![^>]*checked)[^>]*>/);
});
