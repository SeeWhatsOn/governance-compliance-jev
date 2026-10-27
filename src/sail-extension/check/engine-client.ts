import { z } from "zod";
import type { ActivityRequest } from "../../decisions/decide-request.ts";
import type { JevRule } from "../../rule-sets/rule-set.ts";
import type { EngineSettings } from "../stored-settings.ts";

// The check's one call to the engine, `POST /engines/{id}/decide`. Anything short of a readable
// decision counts as "engine unreachable", which the check treats as Review.

const outcomeSchema = z.enum(["Allow", "Review", "Block"]);

// Only the fields the check uses; the engine sends more.
const decisionSchema = z.object({
  outcome: outcomeSchema,
  message: z.string(),
  rules: z.array(
    z.object({ ruleId: z.string(), score: z.number().nullable(), outcome: outcomeSchema }),
  ),
});

/** What the engine decided, and the rule that decided it (null when no rule did). */
export type EngineVerdict = {
  outcome: z.infer<typeof outcomeSchema>;
  message: string;
  ruleId: string | null;
  score: number | null;
};

/** The part of `fetch` the check uses, so tests can pass a fake. */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** One `/decide` call: where, as whom, with which rules, about what. */
export type DecideCall = {
  engineBaseUrl: string;
  settings: EngineSettings | null;
  rules: JevRule[];
  activity: ActivityRequest;
  fetch: FetchLike;
  signal: AbortSignal;
};

function unreachable(reason: string): EngineVerdict {
  return {
    outcome: "Review",
    message: `Engine unreachable: ${reason}.`,
    ruleId: null,
    score: null,
  };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Asks the engine to decide, or returns Review with the reason it couldn't. */
export async function askEngine(call: DecideCall): Promise<EngineVerdict> {
  if (!call.settings) return unreachable("no engine ID or API key in the settings");
  const { engineId, apiKey } = call.settings;
  const url = new URL(`engines/${encodeURIComponent(engineId)}/decide`, call.engineBaseUrl);
  let body: unknown;
  try {
    const res = await call.fetch(url.href, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ rules: call.rules, activity: call.activity }),
      signal: call.signal,
    });
    if (!res.ok) return unreachable(`HTTP ${res.status}`);
    body = await res.json();
  } catch (error) {
    return unreachable(describe(error));
  }
  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) return unreachable("the reply was not a decision");
  const { outcome, message, rules } = parsed.data;
  // The rule behind the outcome: the highest-scoring rule that gave it.
  const decider = rules
    .filter((rule) => rule.outcome === outcome && outcome !== "Allow")
    .toSorted((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
  return { outcome, message, ruleId: decider?.ruleId ?? null, score: decider?.score ?? null };
}
