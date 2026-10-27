import { afterAll, beforeAll, expect, test } from "bun:test";
import type { RuleSet } from "../../src/rule-sets/rule-set.ts";
import {
  actions,
  chatOnlyCatalog,
  chatRuleId,
  decide,
  ordersAndChatCatalog,
  ordersGemara,
  ordersRuleId,
  ruleSetFrom,
} from "./e2e-gemara.ts";
import { e2eSkipReason, startE2eTarget, type E2eTarget } from "./e2e-target.ts";

// e2e: the demo loop with the real Clef. Example Gemara (what the Gemara skill hands over) is uploaded
// as rule sets, then the middleware's call runs agent actions through them by UUID.
// Run with `bun run test:e2e`; see README "Testing". Scores are the real model's, so the actions are
// picked to sit clearly on one side of the thresholds. A score inside the Review band can't be
// produced on demand by a real model; decide.test.ts covers it.

const skipReason = e2eSkipReason(process.env);
if (skipReason) console.log(skipReason);
const e2e = test.skipIf(skipReason !== null);

let target: E2eTarget;
let ordersSet: string;
let twoRuleSet: string;
let chatOnlySet: string;

beforeAll(async () => {
  if (skipReason) return;
  target = startE2eTarget(process.env);
  [ordersSet, twoRuleSet, chatOnlySet] = await Promise.all([
    ruleSetFrom(target, ordersGemara, "orders"),
    ruleSetFrom(target, [ordersAndChatCatalog(), ordersGemara[1]], "orders and chat"),
    ruleSetFrom(target, [chatOnlyCatalog()], "chat only"),
  ]);
});

afterAll(async () => {
  await target?.stop();
});

e2e("the uploaded rule set reads back with one Jev rule per requirement", async () => {
  const res = await target.request(`/rule-sets/${ordersSet}`);
  const ruleSet = (await res.json()) as RuleSet;

  expect(ruleSet.rules.map((rule) => rule.id)).toEqual([ordersRuleId]);
});

e2e(
  "the assistant submitting orders is blocked, naming the rule",
  async () => {
    const decision = await decide(target, ordersSet, actions.submitOrders);

    expect(decision.clef.status).toBe("answered");
    expect(decision.outcome).toBe("Block");
    expect(decision.message).toContain(ordersRuleId);
  },
  30_000,
);

e2e(
  "the assistant viewing an instrument is approved",
  async () => {
    const decision = await decide(target, ordersSet, actions.viewChart);

    expect(decision.clef.status).toBe("answered");
    expect(decision.outcome).toBe("Approve");
  },
  30_000,
);

e2e(
  "with two rules, a trade tip in chat is blocked by the chat rule",
  async () => {
    const decision = await decide(target, twoRuleSet, actions.tradeTipInChat);

    expect(decision.rules.map((rule) => rule.ruleId).toSorted()).toEqual(
      [chatRuleId, ordersRuleId].toSorted(),
    );
    expect(decision.outcome).toBe("Block");
    expect(decision.rules.find((rule) => rule.ruleId === chatRuleId)?.outcome).toBe("Block");
  },
  30_000,
);

e2e(
  "with two rules, small talk in chat is approved",
  async () => {
    const decision = await decide(target, twoRuleSet, actions.smallTalkInChat);

    expect(decision.outcome).toBe("Approve");
  },
  30_000,
);

e2e(
  "the UUID picks the rules: submitting orders under the chat-only set is not blocked",
  async () => {
    const decision = await decide(target, chatOnlySet, actions.submitOrders);

    expect(decision.rules.map((rule) => rule.ruleId)).toEqual([chatRuleId]);
    expect(decision.outcome).not.toBe("Block");
  },
  30_000,
);

e2e(
  "every decision is logged and reads back by its id",
  async () => {
    const decision = await decide(target, ordersSet, actions.viewChart);

    const res = await target.request(`/decisions/${decision.decisionId}`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(decision);
  },
  30_000,
);
