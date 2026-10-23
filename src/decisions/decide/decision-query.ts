import type { Outcome } from "../cel/worst-outcome.ts";
import type { DecisionFilter } from "../evidence/decision-log-store.ts";

const outcomes: readonly Outcome[] = ["Approve", "Review", "Block"];
const knownParams = new Set(["controlId", "outcome", "from", "to"]);

// `from` is inclusive and `to` exclusive; both take any date `Date` parses, e.g. `2026-10-23` or a full ISO time.

/** Reads the GET /decisions query string (`controlId`, `outcome`, `from`, `to`), or explains what is wrong. */
export function readDecisionQuery(
  params: URLSearchParams,
): { ok: true; filter: DecisionFilter } | { ok: false; error: string } {
  // An unknown or misspelt filter would silently widen the result, so it is an error.
  const unknown = [...params.keys()].find((key) => !knownParams.has(key));
  if (unknown !== undefined)
    return {
      ok: false,
      error: `Unknown query parameter ${unknown}. Use controlId, outcome, from or to.`,
    };

  const filter: DecisionFilter = {};
  const controlId = params.get("controlId")?.trim();
  if (controlId) filter.controlId = controlId;

  const outcome = params.get("outcome");
  if (outcome !== null) {
    const match = outcomes.find((o) => o === outcome);
    if (!match) return { ok: false, error: `outcome must be one of ${outcomes.join(", ")}.` };
    filter.outcome = match;
  }

  for (const key of ["from", "to"] as const) {
    const value = params.get(key);
    if (value === null) continue;
    const time = new Date(value);
    if (Number.isNaN(time.getTime()))
      return { ok: false, error: `${key} must be a date or ISO timestamp.` };
    filter[key] = time.toISOString();
  }
  return { ok: true, filter };
}
