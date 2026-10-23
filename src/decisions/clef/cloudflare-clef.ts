import { z } from "zod";
import type { Clef, ClefAnswer, ClefRequest } from "./clef.ts";

// The real Clef: Cloudflare's decision model on Workers AI, called over REST with built-in fetch.
// Clef's wire names (`noul`, `choice`, `probabilities`, the `{ success, result }` envelope) stay in
// this file. Workers AI can't pin a weights version, only the model name: see ADR 0005.

/** The two Clef models Workers AI serves. */
export type ClefModel = "clef" | "clef-flash";

/** Settings for the Workers AI Clef client. `fetch` is injectable so tests can stub the call. */
export type ClefClientOptions = {
  accountId: string;
  apiToken: string;
  model: ClefModel;
  /** A call that takes longer is abandoned and answers `timeout`. */
  timeoutMs: number;
  fetch?: typeof fetch;
};

// Cloudflare's REST envelope. Only what we read is checked; each answer is checked on its own below.
const envelopeSchema = z.object({
  success: z.boolean().optional(),
  errors: z.array(z.object({ message: z.string() })).optional(),
  result: z
    .object({ model: z.string().optional(), answers: z.record(z.string(), z.unknown()).optional() })
    .nullish(),
});

const noulAnswerSchema = z.object({ noul: z.number().min(0).max(1) });
const choiceAnswerSchema = z.object({
  choice: z.string(),
  probabilities: z.record(z.string(), z.number().min(0).max(1)),
});

/** Builds a Clef client pinned to one Workers AI model. Its `ask` never throws. */
export function createClefClient(options: ClefClientOptions): Clef {
  const fetchImpl = options.fetch ?? fetch;
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(options.accountId)}/ai/run/@cf/cloudflare/${options.model}`;

  async function ask(request: ClefRequest): Promise<ClefAnswer> {
    // One signal covers sending, waiting and reading the body. No retry: a late answer is no use.
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { authorization: `Bearer ${options.apiToken}`, "content-type": "application/json" },
      body: JSON.stringify(wireRequest(options.model, request)),
      signal: AbortSignal.timeout(options.timeoutMs),
    });
    const text = await response.text();
    const envelope = parseEnvelope(text);
    if (!response.ok || envelope?.success === false) {
      const reasons = envelope?.errors?.map((e) => e.message).join("; ");
      return unavailable(`Clef answered ${response.status}${reasons ? `: ${reasons}` : ""}`);
    }
    if (!envelope) return unavailable("Clef sent a reply that is not JSON");
    const answers = envelope.result?.answers;
    if (!answers) return unavailable("Clef sent a reply with no answers");

    // A question with no usable score is left out; the engine then gives Review for its requirement.
    const scores: Record<string, number> = {};
    for (const { id } of request.questions) {
      const parsed = noulAnswerSchema.safeParse(answers[id]);
      if (parsed.success) scores[id] = parsed.data.noul;
    }
    const routing = request.routing
      ? routingAnswer(answers[request.routing.id], request.routing.options)
      : undefined;
    return {
      ok: true,
      model: envelope.result?.model ?? options.model,
      scores,
      ...(routing ? { routing } : {}),
    };
  }

  return {
    model: options.model,
    async ask(request) {
      try {
        return await ask(request);
      } catch (error) {
        if (isTimeout(error))
          return {
            ok: false,
            reason: "timeout",
            detail: `Clef gave no answer within ${options.timeoutMs} ms`,
          };
        return unavailable(error instanceof Error ? error.message : String(error));
      }
    },
  };
}

function wireRequest(model: ClefModel, request: ClefRequest): unknown {
  const questions: Record<string, unknown> = {};
  for (const { id, text } of request.questions)
    questions[id] = { type: "noul", instructions: text };
  if (request.routing) {
    const { id, text, options } = request.routing;
    questions[id] = { type: "choice", instructions: text, criteria: options };
  }
  return { model, state: request.state, questions };
}

// Confidence is the probability Clef gave its own pick. A pick outside the options is no answer, so
// the activity stays unrouted and goes to Review.
function routingAnswer(
  raw: unknown,
  options: Record<string, string>,
): { choice: string; confidence: number } | undefined {
  const parsed = choiceAnswerSchema.safeParse(raw);
  if (!parsed.success || !Object.hasOwn(options, parsed.data.choice)) return undefined;
  const confidence = parsed.data.probabilities[parsed.data.choice];
  return confidence === undefined ? undefined : { choice: parsed.data.choice, confidence };
}

function parseEnvelope(text: string): z.infer<typeof envelopeSchema> | null {
  try {
    const parsed = envelopeSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function unavailable(detail: string): ClefAnswer {
  return { ok: false, reason: "unavailable", detail };
}

// AbortSignal.timeout rejects fetch (or the body read) with a DOMException named TimeoutError.
function isTimeout(error: unknown): boolean {
  return error instanceof DOMException && error.name === "TimeoutError";
}
