import { z } from "zod";
import { requirementResults, type DeclaredType } from "../rule-bundle.ts";
import type { DraftReply, DraftRequest, LlmDrafter } from "./llm-drafter.ts";

// The real LlmDrafter: one Claude Messages API call per requirement, over built-in fetch (no SDK package).
// Not run by the default `bun test`; the converter is tested with the fake drafter.

/** Settings for the Claude drafter. `fetch` is injectable so the call can be stubbed. */
export type ClaudeDrafterOptions = {
  apiKey: string;
  model?: string;
  fetch?: typeof fetch;
};

const apiUrl = "https://api.anthropic.com/v1/messages";
const declaredTypes = [
  "string",
  "double",
  "int",
  "bool",
  "list",
  "map",
] as const satisfies readonly DeclaredType[];

const systemPrompt = `You turn one Gemara assessment requirement into a rule for a compliance engine that checks AI agent actions (FDC3 intents and broadcasts) on a trading desktop.

Write one CEL expression that returns exactly one of the strings 'Passed', 'Needs Review', 'Failed' or 'Not Applicable'.

Inputs the expression may read, each of which you must declare with its CEL type. Declaring anything else makes the draft unusable:
- actor.type (string): 'agent' when the source app is one of the agent app ids, otherwise 'human'.
- actor.app_id (string): the FDC3 source app id.
- intent.name (string): the raised FDC3 intent, e.g. 'demo.SubmitOrders'. Empty for a broadcast.
- intent.target_app_id (string): the app the intent is raised to, when the caller names one.
- context.<field>: any field of the FDC3 context object, e.g. context.type (string).
- facts.<question_id> (double, 0 to 1): a Clef score for one of your Clef questions about the message's free text. Only ids of questions you write.
- policy.<key>: a value from the requirement's parameters. The key is the parameter id with - replaced by _ (blocked-intents becomes policy.blocked_intents), always read with a dot, never policy["..."].

Rules:
- Put every threshold and list in policy, taken from the requirement's parameters. Never hard-code them in CEL. Each policy value must equal the parameter's values: the whole list, or for a single-value parameter that one value (a threshold as a number). Add no policy key without a parameter.
- Use Clef only when the decision depends on reading free text (chat messages, notes). Then set uses_clef, name a kebab-case Clef question set, write each question so a classifier can score it 0 to 1, and declare facts.<question_id> as double for every question.
- Rules usually apply to agents only: return 'Not Applicable' when actor.type != 'agent' unless the requirement says otherwise.
- Write plain-English tests a control owner can read: at least one per possible outcome, with inputs keyed by declared name. The engine runs them, so they must agree with your CEL.
- If a previous attempt was rejected, fix exactly what the reason says.
- If no rule over these inputs can check the requirement (it needs a person's judgement, or data the engine doesn't have), set not_automatable_reason to a one-sentence reason and leave the other fields empty. Otherwise set it to "".`;

// Structured outputs need closed objects, so open maps travel as name/value lists with JSON-encoded values.
const outputSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "declarations",
    "policy",
    "uses_clef",
    "clef_question_set",
    "expression",
    "clef_questions",
    "tests",
    "not_automatable_reason",
  ],
  properties: {
    not_automatable_reason: {
      type: "string",
      description: "Empty unless no rule can check this requirement",
    },
    declarations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "type"],
        properties: { name: { type: "string" }, type: { type: "string", enum: declaredTypes } },
      },
    },
    policy: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "value_json"],
        properties: { key: { type: "string" }, value_json: { type: "string" } },
      },
    },
    uses_clef: { type: "boolean" },
    clef_question_set: { type: "string", description: "Empty when uses_clef is false" },
    expression: { type: "string" },
    clef_questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "text"],
        properties: { id: { type: "string" }, text: { type: "string" } },
      },
    },
    tests: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "input", "expect"],
        properties: {
          name: { type: "string" },
          input: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["name", "value_json"],
              properties: { name: { type: "string" }, value_json: { type: "string" } },
            },
          },
          expect: { type: "string", enum: requirementResults },
        },
      },
    },
  },
};

const jsonValue = z.string().transform((raw, ctx): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    ctx.addIssue({ code: "custom", message: `Not JSON: ${raw}` });
    return z.NEVER;
  }
});

const replySchema = z.object({
  declarations: z.array(z.object({ name: z.string().min(1), type: z.enum(declaredTypes) })),
  policy: z.array(z.object({ key: z.string().min(1), value_json: jsonValue })),
  uses_clef: z.boolean(),
  clef_question_set: z.string(),
  // Empty when not automatable, so checked only for a draft (below).
  expression: z.string(),
  clef_questions: z.array(z.object({ id: z.string().min(1), text: z.string().min(1) })),
  tests: z.array(
    z.object({
      name: z.string().min(1),
      input: z.array(z.object({ name: z.string().min(1), value_json: jsonValue })),
      expect: z.enum(requirementResults),
    }),
  ),
  not_automatable_reason: z.string(),
});

const apiResponseSchema = z.object({
  stop_reason: z.string().nullable(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
});

// Turns the model's structured reply into a draft, or not automatable. Throws when it doesn't match the schema.
function parseDraftReply(text: string): DraftReply {
  const reply = replySchema.parse(JSON.parse(text));
  const notAutomatable = reply.not_automatable_reason.trim();
  if (notAutomatable) return { automatable: false, reason: notAutomatable };
  if (!reply.expression.trim()) throw new Error("Claude's draft has no CEL expression");
  const clef = reply.clef_question_set.trim();
  return {
    declarations: Object.fromEntries(reply.declarations.map((d) => [d.name, d.type])),
    policy: Object.fromEntries(reply.policy.map((p) => [p.key, p.value_json])),
    requirement:
      reply.uses_clef && clef
        ? { uses_clef: true, clef, expression: reply.expression }
        : { uses_clef: reply.uses_clef, expression: reply.expression },
    clefQuestions: reply.clef_questions,
    tests: reply.tests.map((t) => ({
      name: t.name,
      input: Object.fromEntries(t.input.map((i) => [i.name, i.value_json])),
      expect: t.expect,
    })),
  };
}

/** Claude-backed `LlmDrafter`. Default model `claude-opus-5-5`. */
export function createClaudeDrafter(options: ClaudeDrafterOptions): LlmDrafter {
  const send = options.fetch ?? fetch;
  const model = options.model ?? "claude-opus-5-5";
  async function draftWithClaude(request: DraftRequest): Promise<DraftReply> {
    const res = await send(apiUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": options.apiKey,
        "anthropic-version": "2023-06-01",
        // Server-side fallback: if a safety classifier declines, the API retries on its recommended model.
        "anthropic-beta": "server-side-fallback-2026-07-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 16000,
        fallbacks: "default",
        output_config: { effort: "high", format: { type: "json_schema", schema: outputSchema } },
        system: systemPrompt,
        messages: [
          {
            role: "user",
            content: `Draft the rule for this requirement:\n${JSON.stringify(request, null, 2)}`,
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Claude API ${res.status}: ${await res.text()}`);
    const body = apiResponseSchema.parse(await res.json());
    if (body.stop_reason === "refusal")
      throw new Error("Claude declined to draft this requirement");
    if (body.stop_reason === "max_tokens")
      throw new Error("Claude's draft was cut off (max_tokens)");
    const text = body.content.findLast((block) => block.type === "text")?.text;
    if (!text) throw new Error("Claude returned no draft");
    return parseDraftReply(text);
  }
  return draftWithClaude;
}
