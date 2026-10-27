import catalog from "../../src/write-rules/examples/gemara/min-ctl-006-control-catalog.json" with { type: "json" };
import policy from "../../src/write-rules/examples/gemara/min-ctl-006-policy.json" with { type: "json" };
import type { Decision } from "../../src/decisions/decide.ts";
import { convertGemaraToRulesFile } from "../../src/rule-sets/convert-gemara-tool.ts";
import type { RulesFile } from "../../src/rule-sets/rules-file.ts";
import type { E2eTarget } from "./e2e-target.ts";

// Demo Gemara and calls shared by the e2e suite and the smoke script.

/** The example rule: the assistant must never submit orders. */
export const ordersRuleId = "apa-ctl-006-execute-prohibit.ar01";

/** The second demo rule: no trade instructions in chat. */
export const chatRuleId = "apa-ctl-007-chat-no-trade-tips.ar01";

/** The example control catalog and policy, as the Gemara skill would hand them over. */
export const ordersGemara: [typeof catalog, typeof policy] = [catalog, policy];

/** The example catalog plus a chat control, so one rule set holds two rules. */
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
export function demoRulesFile(): RulesFile {
  const result = convertGemaraToRulesFile("Portfolio assistant", [ordersAndChatCatalog(), policy]);
  if (!result.ok) throw new Error(result.error);
  return result.rulesFile;
}

/** A catalog holding only the chat control, for a second, separate rule set. */
export function chatOnlyCatalog(): typeof catalog {
  const only = ordersAndChatCatalog();
  only.controls = only.controls.filter((control) => control.id !== "apa-ctl-006-execute-prohibit");
  return only;
}

/** Uploads Gemara as a rule set. Returns the raw response so callers can check refusals too. */
export function uploadRuleSet(
  target: E2eTarget,
  documents: unknown[],
  name = "e2e",
): Promise<Response> {
  return target.request("/rule-sets", {
    method: "POST",
    body: JSON.stringify({ name: `${name} ${new Date().toISOString()}`, documents }),
  });
}

/** Uploads Gemara and returns the new rule set's UUID; throws when the engine refuses it. */
export async function ruleSetFrom(
  target: E2eTarget,
  documents: unknown[],
  name?: string,
): Promise<string> {
  const res = await uploadRuleSet(target, documents, name);
  if (res.status !== 201) throw new Error(`Upload failed ${res.status}: ${await res.text()}`);
  return ((await res.json()) as { ruleSetId: string }).ruleSetId;
}

/** Runs one FDC3 action through a rule set, as the middleware does; throws on anything but 200. */
export async function decide(
  target: E2eTarget,
  ruleSetId: string,
  activity: Record<string, unknown>,
): Promise<Decision> {
  const res = await target.request(`/rule-sets/${ruleSetId}/decide`, {
    method: "POST",
    body: JSON.stringify({ correlationId: `e2e-${crypto.randomUUID()}`, ...activity }),
  });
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
