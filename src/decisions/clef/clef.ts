// The one interface for every Clef call. Clef's own wire names (`noul`, the Workers AI envelope) stay
// inside the real client; the engine only sees these types.

/** One question Clef scores from 0 to 1: a Jev rule's question, under the rule's id. */
export type ClefScoreQuestion = { id: string; text: string };

/** Everything one decision asks Clef, in one call. */
export type ClefRequest = {
  /** What Clef reads: the FDC3 activity. Any JSON. */
  state: unknown;
  /** One question per rule in the rule set, ids unique. */
  questions: ClefScoreQuestion[];
};

/** Why Clef gave no answer. Either way the decision goes to Review, never Approve. */
export type ClefFailure = "timeout" | "unavailable";

/** Plain words for a Clef failure, as decision messages show it. */
export function clefFailureText(reason: ClefFailure): string {
  return reason === "timeout" ? "Clef timed out" : "Clef is unavailable";
}

/** Clef's answer: scores keyed by question id plus the model that answered, or why there is none. */
export type ClefAnswer =
  | {
      ok: true;
      /** The model Clef reports it ran, logged with the decision. */
      model: string;
      scores: Record<string, number>;
    }
  | { ok: false; reason: ClefFailure; detail: string };

/** A Clef client. `ask` never throws: a timeout or outage comes back as `ok: false`. */
export type Clef = {
  /** The model this client is pinned to (e.g. `clef-flash`), logged when Clef gives no answer. */
  model: string;
  ask: (request: ClefRequest) => Promise<ClefAnswer>;
};
