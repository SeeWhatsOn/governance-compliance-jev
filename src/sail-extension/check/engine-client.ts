import { z } from "zod";
import type { ActivityRequest } from "../../decisions/decide-request.ts";
import { outcomes, type Outcome } from "../../decisions/outcome.ts";
import type { JevRule } from "../../rule-sets/rule-set.ts";
import { errorMessage } from "../error-message.ts";
import type { EngineSettings } from "../stored-settings.ts";

// The check's one call to the engine, `POST /decide`. Anything short of a readable decision is
// Review, with a reason that says what went wrong: no answer, refused rules, a rejected API key, or
// an engine error.

const outcomeSchema = z.enum(outcomes);

// Only the fields the check uses; the engine sends more.
const decisionSchema = z.object({
  outcome: outcomeSchema,
  message: z.string(),
  rules: z.array(
    z.object({ ruleId: z.string(), score: z.number().nullable(), outcome: outcomeSchema }),
  ),
});

/** The rule behind a verdict and its score (both null when no rule scored), and the reason. */
export type RuleVerdict = { ruleId: string | null; score: number | null; message: string };

/** What the engine decided, and the rule that decided it. */
export type EngineVerdict = RuleVerdict & { outcome: Outcome };

/** The part of `fetch` the check uses, so tests can pass a fake. */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** One `/decide` call: where, as whom, with which rules, about what. */
export type DecideCall = {
  engineBaseUrl: string;
  settings: EngineSettings;
  rules: JevRule[];
  activity: ActivityRequest;
  fetch: FetchLike;
  signal: AbortSignal;
};

function review(reason: string): EngineVerdict {
  return { outcome: "Review", message: reason, ruleId: null, score: null };
}

const errorReplySchema = z.object({ error: z.string() });

// Why the engine said no, from its status and its `{ error }` body.
async function refusal(res: Response): Promise<EngineVerdict> {
  if (res.status === 400) {
    const body = errorReplySchema.safeParse(await res.json().catch(() => null));
    const why = body.success ? body.data.error : "no reason given";
    return review(`Engine refused the rules: ${why.replace(/\.?$/, ".")}`);
  }
  if (res.status === 401 || res.status === 403) {
    return review("API key rejected: check it in the settings.");
  }
  return review(`Engine error: HTTP ${res.status}.`);
}

/** Asks the engine to decide, or returns Review with the reason it couldn't. */
export async function askEngine(call: DecideCall): Promise<EngineVerdict> {
  const url = new URL("decide", call.engineBaseUrl);
  // A blank key means the engine has none, so the header is left off rather than sent empty.
  const { apiKey } = call.settings;
  const auth: Record<string, string> = apiKey === "" ? {} : { authorization: `Bearer ${apiKey}` };
  let body: unknown;
  try {
    const res = await call.fetch(url.href, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ rules: call.rules, activity: call.activity }),
      signal: call.signal,
    });
    if (!res.ok) return await refusal(res);
    body = await res.json();
  } catch (error) {
    return review(`Engine unreachable: ${errorMessage(error)}.`);
  }
  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) return review("Engine reply was not a decision.");
  const { outcome, message, rules } = parsed.data;
  // The rule behind the outcome: the highest-scoring rule that gave it.
  const decider = rules
    .filter((rule) => rule.outcome === outcome && outcome !== "Allow")
    .toSorted((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
  return { outcome, message, ruleId: decider?.ruleId ?? null, score: decider?.score ?? null };
}
