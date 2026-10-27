import { afterAll, beforeAll, expect, test } from "bun:test";
import type { JevRule } from "../../src/rule-sets/rule-set.ts";
import {
  actions,
  chatOnlyCatalog,
  chatRuleId,
  decide,
  demoRulesFile,
  ordersGemara,
  ordersRuleId,
  rulesFrom,
} from "./e2e-gemara.ts";
import { e2eSkipReason, startE2eTarget, type E2eTarget } from "./e2e-target.ts";

// e2e: the demo loop with the real Clef. Example Gemara (what the Gemara skill hands over) is converted
// to Jev rules, then the middleware's call sends agent actions with those rules to `/decide`.
// Run with `bun run test:e2e`; see README "Testing". Scores are the real model's, so the actions are
// picked to sit clearly on one side of the thresholds. A score inside the Review band can't be
// produced on demand by a real model; decide.test.ts covers it.

const skipReason = e2eSkipReason(process.env);
if (skipReason) console.log(skipReason);
const e2e = test.skipIf(skipReason !== null);

let target: E2eTarget;
const ordersRules: JevRule[] = rulesFrom(ordersGemara);
// The two-rule case uses the rules file `convert_gemara` hands back, as pasted into Sail.
const demoFile = await demoRulesFile();
const twoRules: JevRule[] = demoFile.rules;
const chatOnlyRules: JevRule[] = rulesFrom([chatOnlyCatalog()]);

beforeAll(() => {
  if (!skipReason) target = startE2eTarget(process.env);
});

afterAll(async () => {
  await target?.stop();
});

e2e("the example Gemara converts to one Jev rule per requirement", () => {
  expect(ordersRules.map((rule) => rule.id)).toEqual([ordersRuleId]);
});

e2e(
  "the assistant submitting orders is blocked, naming the rule",
  async () => {
    const decision = await decide(target, ordersRules, actions.submitOrders);

    expect(decision.clef.status).toBe("answered");
    expect(decision.outcome).toBe("Block");
    expect(decision.message).toContain(ordersRuleId);
  },
  30_000,
);

e2e(
  "the assistant viewing an instrument is allowed",
  async () => {
    const decision = await decide(target, ordersRules, actions.viewChart);

    expect(decision.clef.status).toBe("answered");
    expect(decision.outcome).toBe("Allow");
  },
  30_000,
);

e2e(
  "with two rules, a trade tip in chat is blocked by the chat rule",
  async () => {
    const decision = await decide(target, twoRules, actions.tradeTipInChat);

    expect(decision.rulesHash).toBe(demoFile.rulesHash);
    expect(decision.rules.map((rule) => rule.ruleId).toSorted()).toEqual(
      [chatRuleId, ordersRuleId].toSorted(),
    );
    expect(decision.outcome).toBe("Block");
    expect(decision.rules.find((rule) => rule.ruleId === chatRuleId)?.outcome).toBe("Block");
  },
  30_000,
);

e2e(
  "with two rules, small talk in chat is allowed",
  async () => {
    const decision = await decide(target, twoRules, actions.smallTalkInChat);

    expect(decision.outcome).toBe("Allow");
  },
  30_000,
);

e2e(
  "the rules sent pick what runs: submitting orders with only the chat rule is not blocked",
  async () => {
    const decision = await decide(target, chatOnlyRules, actions.submitOrders);

    expect(decision.rules.map((rule) => rule.ruleId)).toEqual([chatRuleId]);
    expect(decision.outcome).not.toBe("Block");
  },
  30_000,
);

e2e(
  "every decision comes back whole: outcome, rule, score and the rules hash",
  async () => {
    const decision = await decide(target, ordersRules, actions.viewChart);

    expect(decision.decisionId).toMatch(/^dec-/);
    expect(decision.rulesHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(["Allow", "Review", "Block"]).toContain(decision.outcome);
    expect(decision.rules.map((rule) => rule.ruleId)).toEqual(ordersRules.map((rule) => rule.id));
  },
  30_000,
);
