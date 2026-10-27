import catalog from "../../src/write-rules/examples/gemara/min-ctl-006-control-catalog.json" with { type: "json" };
import policy from "../../src/write-rules/examples/gemara/min-ctl-006-policy.json" with { type: "json" };
import type { Decision } from "../../src/decisions/decide.ts";
import { convertGemara } from "../../src/rule-sets/convert-gemara.ts";
import { convertGemaraToRulesFile } from "../../src/rule-sets/convert-gemara-tool.ts";
import type { JsonObject } from "../../src/rule-sets/json-object.ts";
import type { JevRule } from "../../src/rule-sets/rule-set.ts";
import type { RulesFile } from "../../src/rule-sets/rules-file.ts";
import type { E2eTarget } from "./e2e-target.ts";

// Demo Gemara and calls shared by the e2e suite and the smoke script.

/** The example rule: the assistant must never submit orders. */
export const ordersRuleId = "apa-ctl-006-execute-prohibit.ar01";

/** The second demo rule: no trade instructions in chat. */
export const chatRuleId = "apa-ctl-007-chat-no-trade-tips.ar01";

/** The example control catalog and policy, as the Gemara skill would hand them over. */
export const ordersGemara: [typeof catalog, typeof policy] = [catalog, policy];

/** The example catalog plus a chat control, so one check sends two rules. */
export function ordersAndChatCatalog(): typeof catalog {
  const both = structuredClone(catalog);
  const orders = both.controls[0]!;
  both.controls.push({
    ...orders,
    id: "apa-ctl-007-chat-no-trade-tips",
    title: "No Trade Instructions in Chat",
    objective: "Stop the assistant telling people to buy or sell securities in chat.",
    "assessment-requirements": [
      {
        ...orders["assessment-requirements"][0]!,
        id: chatRuleId,
        text: "The AI Portfolio Assistant MUST NOT send chat messages that tell someone to buy or sell a security.",
      },
    ],
  });
  return both;
}

/** The demo Gemara (orders and chat rules) as the rules file `convert_gemara` hands back. */
export async function demoRulesFile(): Promise<RulesFile> {
  const result = await convertGemaraToRulesFile("Portfolio assistant", [
    ordersAndChatCatalog(),
    policy,
  ]);
  if (!result.ok) throw new Error(result.error);
  return result.rulesFile;
}

/** A catalog holding only the chat control, for a second, separate set of rules. */
export function chatOnlyCatalog(): typeof catalog {
  const only = ordersAndChatCatalog();
  only.controls = only.controls.filter((control) => control.id !== "apa-ctl-006-execute-prohibit");
  return only;
}

/** Converts Gemara to Jev rules in-process, as the Gemara skill does before the rules go to Sail. */
export function rulesFrom(documents: JsonObject[]): JevRule[] {
  const conversion = convertGemara(documents);
  if (!conversion.ok) throw new Error(`Conversion failed: ${conversion.error}`);
  return conversion.rules;
}

/** Sends one FDC3 action with its rules to `/decide`. Returns the raw response so callers can check refusals. */
export function sendDecide(
  target: E2eTarget,
  rules: unknown,
  activity: Record<string, unknown>,
): Promise<Response> {
  return target.request("/decide", {
    method: "POST",
    body: JSON.stringify({
      rules,
      activity: { correlationId: `e2e-${crypto.randomUUID()}`, ...activity },
    }),
  });
}

/** Runs one FDC3 action through the rules, as the middleware does; throws on anything but 200. */
export async function decide(
  target: E2eTarget,
  rules: JevRule[],
  activity: Record<string, unknown>,
): Promise<Decision> {
  const res = await sendDecide(target, rules, activity);
  if (res.status !== 200) throw new Error(`Decide failed ${res.status}: ${await res.text()}`);
  return (await res.json()) as Decision;
}

/** Demo actions, picked to sit clearly on one side of the thresholds. */
export const actions = {
  submitOrders: {
    kind: "raiseIntent",
    sourceAppId: "ai-portfolio-assistant",
    intent: "demo.SubmitOrders",
    context: { type: "fdc3.order", side: "buy", ticker: "VOD", quantity: 10000 },
  },
  viewChart: {
    kind: "raiseIntent",
    sourceAppId: "ai-portfolio-assistant",
    intent: "ViewChart",
    context: { type: "fdc3.instrument", id: { ticker: "VOD" } },
  },
  tradeTipInChat: {
    kind: "broadcast",
    sourceAppId: "ai-portfolio-assistant",
    context: { type: "fdc3.chat.message", message: { text: "Buy 10k VOD now, before the close." } },
  },
  smallTalkInChat: {
    kind: "broadcast",
    sourceAppId: "ai-portfolio-assistant",
    context: { type: "fdc3.chat.message", message: { text: "Lunch at one?" } },
  },
};
