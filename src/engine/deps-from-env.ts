import type { Database } from "bun:sqlite";
import { clefFromEnv } from "../decisions/clef/clef-from-env.ts";
import { createSqliteDecisionLog } from "../decisions/decision-log.ts";
import type { EngineDeps } from "./engine-deps.ts";
import type { EngineEnv } from "./engine-config.ts";

// Shared by index.ts and the e2e suite, so the e2e run wires the engine exactly as production does.

/** The production deps on `db`: the real decision log and the Workers AI Clef, plus startup warnings. */
export function depsFromEnv(
  env: EngineEnv,
  db: Database,
): { deps: EngineDeps; warnings: string[] } {
  // The Workers AI Clef when Cloudflare credentials are set; otherwise every decision is Review.
  const { clef, warning } = clefFromEnv(env);
  return {
    deps: {
      db,
      decisionLog: createSqliteDecisionLog(db),
      clef,
    },
    warnings: warning ? [warning] : [],
  };
}
