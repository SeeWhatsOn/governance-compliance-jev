import type { Clef } from "./clef.ts";

/** The Clef for an engine with no Clef credentials: it never answers, so Clef-backed rules give Review. */
export function unconfiguredClef(model: string): Clef {
  return {
    model,
    async ask() {
      return { ok: false, reason: "unavailable", detail: "Clef is not configured on this engine" };
    },
  };
}
