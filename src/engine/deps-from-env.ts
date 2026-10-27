import { clefFromEnv } from "../decisions/clef/clef-from-env.ts";
import type { EngineDeps } from "./engine-deps.ts";
import type { EngineEnv } from "./engine-config.ts";

// Shared by index.ts and the e2e suite, so the e2e run wires the engine exactly as production does.

/** The production deps: the Workers AI Clef, plus startup warnings. */
export function depsFromEnv(env: EngineEnv): { deps: EngineDeps; warnings: string[] } {
  // The Workers AI Clef when Cloudflare credentials are set; otherwise every decision is Review.
  const { clef, warning } = clefFromEnv(env);
  return { deps: { clef, log: console.log }, warnings: warning ? [warning] : [] };
}
