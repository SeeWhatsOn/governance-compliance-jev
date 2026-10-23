import { expect, test } from "bun:test";
import { createClaudeDrafter } from "./claude-llm-drafter.ts";
import type { DraftRequest } from "./llm-drafter.ts";

// The Claude call is stubbed: these check how the drafter reads the model's structured reply.

const request: DraftRequest = {
  control: { id: "c1", title: "Control", objective: "Objective" },
  requirement: { id: "c1.ar01", text: "Staff MUST be polite." },
  parameters: [],
  sensitiveActivities: [],
  agentAppIds: ["ai-portfolio-assistant"],
};

/** A drafter whose Claude API answers with `reply` as the model's JSON text. */
function drafterReplying(reply: Record<string, unknown>) {
  const body = {
    stop_reason: "end_turn",
    content: [{ type: "text", text: JSON.stringify(reply) }],
  };
  const stub = async () => Response.json(body);
  return createClaudeDrafter({
    apiKey: "test",
    fetch: Object.assign(stub, { preconnect: fetch.preconnect }),
  });
}

const emptyDraft = {
  declarations: [],
  policy: [],
  uses_clef: false,
  clef_question_set: "",
  expression: "",
  clef_questions: [],
  tests: [],
};

test("a reply with a not-automatable reason comes back as not automatable", async () => {
  const drafter = drafterReplying({
    ...emptyDraft,
    not_automatable_reason: "Politeness needs a person to judge",
  });

  expect(await drafter(request)).toEqual({
    automatable: false,
    reason: "Politeness needs a person to judge",
  });
});

test("a reply with an empty not-automatable reason is a draft", async () => {
  const drafter = drafterReplying({
    ...emptyDraft,
    declarations: [{ name: "actor.type", type: "string" }],
    expression: "actor.type == 'agent' ? 'Passed' : 'Not Applicable'",
    tests: [
      { name: "Agent", input: [{ name: "actor.type", value_json: '"agent"' }], expect: "Passed" },
    ],
    not_automatable_reason: "",
  });

  expect(await drafter(request)).toMatchObject({
    declarations: { "actor.type": "string" },
    tests: [{ name: "Agent", input: { "actor.type": "agent" }, expect: "Passed" }],
  });
});
