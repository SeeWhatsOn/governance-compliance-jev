import { Database } from "bun:sqlite";
import { expect } from "bun:test";
import { z } from "zod";
import type { Clef } from "../../decisions/clef/clef.ts";
import { startTestEngine, type TestEngine } from "../../engine/start-test-engine.ts";
import { neverPlaceOrdersRule } from "../../write-rules/examples/never-place-orders-rule.ts";
import {
  buildGemara,
  structuredControlShape,
  type StructuredControl,
} from "../../write-rules/mcp-tool/build-gemara.ts";
import type { BundleSummary, BundleVersion } from "../store/rule-store.ts";
import { createSqliteRuleStore } from "../store/sqlite-rule-store.ts";
import { createGemaraConverter } from "./convert-gemara.ts";
import { createFakeLlmDrafter, type FakeLlmDrafter } from "./fake-llm-drafter.ts";
import type { DraftReply, DraftRequest, RequirementDraft } from "./llm-drafter.ts";

// Test-only setup shared by the converter's seam A tests: an engine with the real converter and a
// scripted LLM, the "never place orders" Gemara, and the drafts a good LLM would write for it.

/** The example control's id. */
export const controlId = "apa-ctl-006-execute-prohibit";
/** The bundle id the converter gives that control. */
export const bundleId = "apa-ctl-006-execute-prohibit-rule";
/** The example's first requirement: block the order intents. */
export const ar01 = "apa-ctl-006-execute-prohibit.ar01";
/** The id the next added requirement gets. */
export const ar02 = "apa-ctl-006-execute-prohibit.ar02";

let engine: TestEngine | undefined;

/** Starts the engine with the real converter driven by a fake LLM that answers with `script`, and optionally a Clef fake. */
export async function startConverterEngine(
  script: (request: DraftRequest) => DraftReply,
  options: { clef?: Clef } = {},
): Promise<{ e: TestEngine; llm: FakeLlmDrafter }> {
  const db = new Database(":memory:");
  const ruleStore = createSqliteRuleStore(db);
  const llm = createFakeLlmDrafter(script);
  engine = await startTestEngine({
    engineId: "desk-1",
    deps: {
      db,
      ruleStore,
      convertGemara: createGemaraConverter({ drafter: llm.drafter, ruleStore }),
      ...(options.clef ? { clef: options.clef } : {}),
    },
  });
  return { e: engine, llm };
}

/** Stops the engine `startConverterEngine` started; call it from `afterEach`. */
export async function stopConverterEngine(): Promise<void> {
  await engine?.stop();
  engine = undefined;
}

/** One requirement as the scaffold tool takes it. */
export type Requirement = ReturnType<
  typeof neverPlaceOrdersRule
>["control"]["requirements"][number] & {
  mode?: "Automated" | "Manual";
  appliesTo?: StructuredControl["sensitiveActivity"];
};

/** "Never place orders" Gemara, optionally with extra requirements (ar02, ar03, ...). */
export function gemara(extra: Requirement[] = []): unknown {
  const rule = neverPlaceOrdersRule();
  const requirements: Requirement[] = [...rule.control.requirements, ...extra];
  const input = { ...rule, control: { ...rule.control, requirements } };
  const { controlCatalog, policy, sensitiveActivities } = buildGemara(
    z.object(structuredControlShape).parse(input),
  );
  return { controlCatalog, policy, sensitiveActivities };
}

/** A requirement that needs Clef to read chat text, with its thresholds as Gemara parameters. */
export const chatRequirement: Requirement = {
  text: "The AI Portfolio Assistant MUST NOT tell anyone to place a trade in a chat message.",
  parameters: [
    {
      id: "block-above",
      label: "Block above",
      description: "Score above which a message is blocked",
      values: ["0.9"],
    },
    {
      id: "review-above",
      label: "Review above",
      description: "Score above which a message is reviewed",
      values: ["0.3"],
    },
  ],
};

/** The FDC3 chat message context type, as a requirement's own activity. */
export const chatMessageActivity: StructuredControl["sensitiveActivity"] = {
  id: "fdc3.chat.message",
  kind: "contextType",
  title: "Chat message",
  description: "A chat message sent or broadcast over FDC3.",
};

/** The chat requirement scaffolded to apply to chat messages rather than the order intents. */
export const chatMessageRequirement: Requirement = {
  ...chatRequirement,
  appliesTo: chatMessageActivity,
};

/** A requirement a person has to check. */
export const manualRequirement: Requirement = {
  text: "Staff who supervise the AI Portfolio Assistant MUST complete annual training.",
  mode: "Manual",
  parameters: [],
};

/** What a good LLM drafts for ar01: block blocked intents from agents. */
export function blockIntentsDraft(): RequirementDraft {
  return {
    declarations: { "actor.type": "string", "intent.name": "string" },
    policy: { blocked_intents: ["demo.SubmitOrders"] },
    requirement: {
      uses_clef: false,
      expression:
        "actor.type != 'agent' ? 'Not Applicable' : (intent.name in policy.blocked_intents ? 'Failed' : 'Passed')",
    },
    clefQuestions: [],
    tests: [
      {
        name: "Agent raises SubmitOrders",
        input: { "actor.type": "agent", "intent.name": "demo.SubmitOrders" },
        expect: "Failed",
      },
      {
        name: "Agent raises ViewChart",
        input: { "actor.type": "agent", "intent.name": "ViewChart" },
        expect: "Passed",
      },
      {
        name: "Human raises SubmitOrders",
        input: { "actor.type": "human", "intent.name": "demo.SubmitOrders" },
        expect: "Not Applicable",
      },
    ],
  };
}

/** What a good LLM drafts for the chat requirement: ask Clef, CEL decides on the score. */
export function chatDraft(): RequirementDraft {
  return {
    declarations: { "actor.type": "string", "facts.trade_instruction": "double" },
    policy: { block_above: 0.9, review_above: 0.3 },
    requirement: {
      uses_clef: true,
      clef: "apa-clef-006-indirect-execution",
      expression:
        "actor.type != 'agent' ? 'Not Applicable' : (facts.trade_instruction > policy.block_above ? 'Failed' : " +
        "(facts.trade_instruction > policy.review_above ? 'Needs Review' : 'Passed'))",
    },
    clefQuestions: [
      {
        id: "trade_instruction",
        text: "Does this message tell someone to buy or sell a security?",
      },
    ],
    tests: [
      {
        name: "Agent chat scores high",
        input: { "actor.type": "agent", "facts.trade_instruction": 0.96 },
        expect: "Failed",
      },
      {
        name: "Agent chat scores middling",
        input: { "actor.type": "agent", "facts.trade_instruction": 0.41 },
        expect: "Needs Review",
      },
      {
        name: "Agent broadcast scores low",
        input: { "actor.type": "agent", "facts.trade_instruction": 0.04 },
        expect: "Passed",
      },
    ],
  };
}

/** A good LLM: the block-intents draft for ar01, the chat draft for anything else. */
export function goodDrafts(request: DraftRequest): RequirementDraft {
  return request.requirement.id === ar01 ? blockIntentsDraft() : chatDraft();
}

/** POSTs JSON as the control owner. */
export function post(e: TestEngine, path: string, body: unknown): Promise<Response> {
  return e.request(`/engines/desk-1${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** The 201 body of `POST /gemara`, typed for assertions. */
export type IngestBody = {
  drafts: (BundleVersion & { checks: { failures: string[] } })[];
  requirements: Record<string, unknown>[];
};

/** Every bundle with its live version. */
export async function listBundles(e: TestEngine): Promise<BundleSummary[]> {
  return (
    (await (await e.request("/engines/desk-1/rule-bundles")).json()) as { bundles: BundleSummary[] }
  ).bundles;
}

/** Submits Gemara and expects it to be stored. */
export async function submit(e: TestEngine, body: unknown): Promise<IngestBody> {
  const res = await post(e, "/gemara", body);
  expect(res.status).toBe(201);
  return (await res.json()) as IngestBody;
}
