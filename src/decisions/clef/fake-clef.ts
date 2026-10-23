import type { Clef, ClefAnswer, ClefRequest } from "./clef.ts";

/** How the fake answers: scores by question id, an optional routing answer, or a failure. */
export type FakeClefOptions = {
  /** Scores by question id. A question with no score here is left out of the answer. */
  scores?: Record<string, number>;
  routing?: { choice: string; confidence: number };
  /** `fail` answers unavailable, `timeout` answers timed out; default `ok`. */
  mode?: "ok" | "fail" | "timeout";
  /** Model the fake reports; default `clef-fake`. */
  model?: string;
};

/** The fake Clef plus every request it was sent. */
export type FakeClef = { clef: Clef; calls: ClefRequest[] };

/** Test-only Clef: answers with the scores the test set, or fails or times out on demand. */
export function createFakeClef(options: FakeClefOptions = {}): FakeClef {
  const model = options.model ?? "clef-fake";
  const calls: ClefRequest[] = [];
  return {
    calls,
    clef: {
      model,
      async ask(request): Promise<ClefAnswer> {
        calls.push(structuredClone(request));
        if (options.mode === "timeout")
          return { ok: false, reason: "timeout", detail: "fake Clef timed out" };
        if (options.mode === "fail")
          return { ok: false, reason: "unavailable", detail: "fake Clef is down" };
        const scores: Record<string, number> = {};
        for (const { id } of request.questions) {
          const score = options.scores?.[id];
          if (score !== undefined) scores[id] = score;
        }
        return {
          ok: true,
          model,
          scores,
          ...(options.routing && request.routing ? { routing: options.routing } : {}),
        };
      },
    },
  };
}
