import { z } from "zod";
import type { Clef, ClefAnswer, ClefRequest } from "./clef.ts";

// The real Clef: Cloudflare's decision model, called over REST with built-in fetch. On Workers AI, or the
// same model served locally (e.g. Ollama), which takes the same body and replies without the envelope.
// Clef's wire names (`noul`, the `{ success, result }` envelope) stay in this file. Workers AI can't pin a weights version, only the model name: see README "Design decisions".

/** The two Clef models Workers AI serves. */
export type ClefModel = "clef" | "clef-flash";

/** Where Clef calls go: Workers AI with an account and token, or a local Clef by URL with no token. */
export type ClefEndpoint = { accountId: string; apiToken: string } | { url: string };

/** Settings for the Clef client. `fetch` is injectable so tests can stub the call. */
export type ClefClientOptions = {
  endpoint: ClefEndpoint;
  model: ClefModel;
  /** A call that takes longer is abandoned and answers `timeout`. */
  timeoutMs: number;
  fetch?: typeof fetch;
};

const resultSchema = z.object({
  model: z.string().optional(),
  answers: z.record(z.string(), z.unknown()).optional(),
});

// Cloudflare's REST envelope, or a local Clef's bare result (with `error` on failure). Only what we read
// is checked; each answer is checked on its own below.
const envelopeSchema = resultSchema.extend({
  success: z.boolean().optional(),
  errors: z.array(z.object({ message: z.string() })).optional(),
  error: z.string().optional(),
  result: resultSchema.nullish(),
});

const noulAnswerSchema = z.object({ noul: z.number().min(0).max(1) });

/** Builds a Clef client pinned to one model. Its `ask` never throws. */
export function createClefClient(options: ClefClientOptions): Clef {
  const fetchImpl = options.fetch ?? fetch;
  const { endpoint } = options;
  const url =
    "url" in endpoint
      ? endpoint.url
      : `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(endpoint.accountId)}/ai/run/@cf/cloudflare/${options.model}`;
  const auth: Record<string, string> =
    "apiToken" in endpoint ? { authorization: `Bearer ${endpoint.apiToken}` } : {};

  async function ask(request: ClefRequest): Promise<ClefAnswer> {
    // One signal covers sending, waiting and reading the body. No retry: a late answer is no use.
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify(wireRequest(options.model, request)),
      signal: AbortSignal.timeout(options.timeoutMs),
    });
    const text = await response.text();
    const envelope = parseEnvelope(text);
    if (!response.ok || envelope?.success === false) {
      const reasons = [...(envelope?.errors?.map((e) => e.message) ?? []), envelope?.error ?? ""]
        .filter(Boolean)
        .join("; ");
      return unavailable(`Clef answered ${response.status}${reasons ? `: ${reasons}` : ""}`);
    }
    if (!envelope) return unavailable("Clef sent a reply that is not JSON");
    const result = envelope.result ?? envelope;
    const answers = result.answers;
    if (!answers) return unavailable("Clef sent a reply with no answers");

    // A question with no usable score is left out; the engine then gives Review for its rule.
    const scores: Record<string, number> = {};
    for (const { id } of request.questions) {
      const parsed = noulAnswerSchema.safeParse(answers[id]);
      if (parsed.success) scores[id] = parsed.data.noul;
    }
    return { ok: true, model: result.model ?? options.model, scores };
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
  return { model, state: request.state, questions };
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
