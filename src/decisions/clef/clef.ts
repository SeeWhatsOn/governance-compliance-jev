// The one interface for every Clef call (spec "Clef adapter"). Clef's own wire names (`noul`, `choice`,
// the Workers AI envelope) stay inside the real client; the engine only sees these types.

/** One yes/no question Clef scores from 0 to 1; the score reaches CEL as `facts.<id>`. */
export type ClefScoreQuestion = { id: string; text: string };

// Clef picks one option, `none` included, and says how confident it is; the engine compares that to the
// policy's routing threshold.

/** A choice question for routing an unknown activity. */
export type ClefRoutingQuestion = { id: string; text: string; options: Record<string, string> };

/** Everything one decision asks Clef, in one call. */
export type ClefRequest = {
  /** What Clef reads: the activity's intent and context. Any JSON. */
  state: unknown;
  /** Score questions from every matched Clef-backed requirement, ids unique. */
  questions: ClefScoreQuestion[];
  routing?: ClefRoutingQuestion;
};

/** Why Clef gave no answer. Either way the decision goes to Review, never Approve. */
export type ClefFailure = "timeout" | "unavailable";

/** How one Clef call went, as evidence logs it: the model, status and timings. */
export type ClefCall = {
  /** The model Clef reported, or the pinned model when it gave no answer. */
  model: string;
  status: "answered" | ClefFailure;
  detail?: string;
  askedAt: string;
  answeredAt: string;
};

/** Plain words for a Clef failure, as decision messages and logs show it. */
export function clefFailureText(reason: ClefFailure): string {
  return reason === "timeout" ? "Clef timed out" : "Clef is unavailable";
}

/** Clef's answer: scores keyed by question id plus the model that answered, or why there is none. */
export type ClefAnswer =
  | {
      ok: true;
      /** The model Clef reports it ran, logged as evidence. */
      model: string;
      scores: Record<string, number>;
      routing?: { choice: string; confidence: number };
    }
  | { ok: false; reason: ClefFailure; detail: string };

/** A Clef client. `ask` never throws: a timeout or outage comes back as `ok: false`. */
export type Clef = {
  /** The model this client is pinned to (e.g. `clef-flash`), logged when Clef gives no answer. */
  model: string;
  ask: (request: ClefRequest) => Promise<ClefAnswer>;
};
