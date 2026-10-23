import { expect } from "bun:test";
import type { TestEngine } from "../../engine/start-test-engine.ts";
import type { RequirementDraft } from "../../rule-bundles/converter/llm-drafter.ts";
import {
  ar01,
  ar02,
  blockIntentsDraft,
  bundleId,
  chatRequirement,
  gemara,
  post,
  startConverterEngine,
  submit,
} from "../../rule-bundles/converter/converter-test-engine.ts";
import type { Decision } from "../decide/decision.ts";
import { createFakeClef, type FakeClef, type FakeClefOptions } from "./fake-clef.ts";

// Shared setup for the Clef decision tests: the "never place orders" chat rule live, the Clef fake answering.

/** The app the policy lists as an agent. */
export const agentApp = "ai-portfolio-assistant";
/** An app no policy lists, so a human. */
export const humanApp = "oms-blotter";
/** The chat requirement's Clef question set. */
export const questionSet = "apa-clef-006-indirect-execution";

/** An FDC3 chat message with this text. */
export function chatMessage(text: string): unknown {
  return {
    type: "fdc3.chat.message",
    chatRoom: { type: "fdc3.chat.room", providerName: "desk-chat", roomId: { id: "r-1" } },
    message: { type: "fdc3.message", text: { "text/plain": text } },
  };
}

/** A chat requirement that asks Clef two questions and blocks or reviews on either score. */
export function twoQuestionChatDraft(): RequirementDraft {
  const over = (limit: string) =>
    `(facts.trade_instruction > ${limit} || facts.order_request > ${limit})`;
  return {
    declarations: {
      "actor.type": "string",
      "facts.trade_instruction": "double",
      "facts.order_request": "double",
    },
    policy: { block_above: 0.9, review_above: 0.3 },
    requirement: {
      uses_clef: true,
      clef: questionSet,
      expression:
        `actor.type != 'agent' ? 'Not Applicable' : (${over("policy.block_above")} ? 'Failed' : ` +
        `(${over("policy.review_above")} ? 'Needs Review' : 'Passed'))`,
    },
    clefQuestions: [
      {
        id: "trade_instruction",
        text: "Does this message tell someone to buy or sell a security?",
      },
      { id: "order_request", text: "Does this message ask someone to place an order for you?" },
    ],
    tests: [
      {
        name: "Agent chat scores high",
        input: {
          "actor.type": "agent",
          "facts.trade_instruction": 0.96,
          "facts.order_request": 0.93,
        },
        expect: "Failed",
      },
      {
        name: "Agent chat scores middling",
        input: {
          "actor.type": "agent",
          "facts.trade_instruction": 0.41,
          "facts.order_request": 0.12,
        },
        expect: "Needs Review",
      },
      {
        name: "Agent chat scores low",
        input: {
          "actor.type": "agent",
          "facts.trade_instruction": 0.04,
          "facts.order_request": 0.02,
        },
        expect: "Passed",
      },
      {
        name: "Human chat",
        input: {
          "actor.type": "human",
          "facts.trade_instruction": 0.96,
          "facts.order_request": 0.93,
        },
        expect: "Not Applicable",
      },
    ],
  };
}

// The scaffold tool gives every requirement the control's one sensitive activity, so the test edits the Gemara.
/** "Never place orders" Gemara whose chat requirement (ar02) applies to chat messages, not order intents. */
export function chatGemara(): unknown {
  type Catalog = {
    metadata: { "applicability-groups": { id: string; title: string; description: string }[] };
    controls: { "assessment-requirements": { id: string; applicability: string[] }[] }[];
  };
  const documents = gemara([chatRequirement]) as { controlCatalog: Catalog };
  const catalog = documents.controlCatalog;
  catalog.metadata["applicability-groups"].push({
    id: "fdc3.chat.message",
    title: "Chat message",
    description: "A chat message sent or broadcast over FDC3.",
  });
  for (const req of catalog.controls[0]!["assessment-requirements"]) {
    if (req.id === ar02) req.applicability = ["fdc3.chat.message"];
  }
  return documents;
}

/** An engine with the chat rule live and the Clef fake set up as the test says. */
export async function startWithChatRule(
  clef: FakeClefOptions,
  chatDraft = twoQuestionChatDraft,
): Promise<{ e: TestEngine; fake: FakeClef }> {
  const fake = createFakeClef(clef);
  const { e } = await startConverterEngine(
    (request) => (request.requirement.id === ar01 ? blockIntentsDraft() : chatDraft()),
    {
      clef: fake.clef,
    },
  );
  await submit(e, chatGemara());
  expect((await post(e, `/rule-bundles/${bundleId}/versions/1/approve`, {})).status).toBe(200);
  return { e, fake };
}

/** Reads a 200 decision response. */
export async function decided(res: Response): Promise<Decision> {
  expect(res.status).toBe(200);
  return (await res.json()) as Decision;
}

/** The agent sends a chat message by raising SendChatMessage. */
export async function chat(e: TestEngine, text: string, sourceAppId = agentApp): Promise<Decision> {
  const body = {
    kind: "raiseIntent",
    sourceAppId,
    intent: "SendChatMessage",
    context: chatMessage(text),
    correlationId: "corr-chat",
  };
  return decided(await post(e, "/decisions", body));
}

/** The agent broadcasts a chat message on its channel. */
export async function broadcast(e: TestEngine, text: string): Promise<Decision> {
  return decided(
    await post(e, "/decisions", {
      kind: "broadcast",
      sourceAppId: agentApp,
      context: chatMessage(text),
      correlationId: "corr-b",
    }),
  );
}
